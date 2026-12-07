// Data layer. Two backends with the same shape:
//  - Firebase (shared, real time) when firebase-config.js has an apiKey
//  - Local (this device only) for testing before Firebase is set up
// Event: { id, type: 'sleep'|'nursing'|'bottle'|'diaper', start: ms, end: ms|null,
//          side?: 'L'|'R', ml?: number, kind?: 'pee'|'poo'|'both', by?: string }
import { firebaseConfig } from './firebase-config.js';

const FB = 'https://www.gstatic.com/firebasejs/13.4.0/';
export const isLocal = !firebaseConfig.apiKey;

export async function createStore() {
  return isLocal ? localStore() : firebaseStore();
}

function localStore() {
  const KEY = 'bt-events', SKEY = 'bt-settings';
  const listeners = new Set(), setListeners = new Set();
  const read = () => JSON.parse(localStorage.getItem(KEY) || '[]');
  const write = (evs) => { localStorage.setItem(KEY, JSON.stringify(evs)); emit(); };
  const emit = () => { const evs = read().sort((a, b) => b.start - a.start); listeners.forEach(cb => cb(evs)); };
  const readSet = () => JSON.parse(localStorage.getItem(SKEY) || '{}');
  window.addEventListener('storage', (e) => { if (e.key === KEY) emit(); if (e.key === SKEY) setListeners.forEach(cb => cb(readSet())); });
  return {
    user: { email: 'local', name: 'Test' },
    onAuth(cb) { cb(this.user); },
    async login() {}, async logout() {},
    subscribe(cb, onErr) { listeners.add(cb); emit(); return () => listeners.delete(cb); },
    async add(ev) { const id = crypto.randomUUID(); const evs = read(); evs.push({ ...ev, id, by: 'Test' }); write(evs); return id; },
    async update(id, patch) { write(read().map(e => e.id === id ? { ...e, ...patch } : e)); },
    async remove(id) { write(read().filter(e => e.id !== id)); },
    subscribeSettings(cb) { setListeners.add(cb); cb(readSet()); },
    async saveSettings(s) { const v = { ...readSet(), ...s }; localStorage.setItem(SKEY, JSON.stringify(v)); setListeners.forEach(cb => cb(v)); },
    onSync() {},
    async enablePush() { throw new Error('local'); },
  };
}

const fire = (p) => p.catch((e) => window.dispatchEvent(new CustomEvent('store-error', { detail: e })));

async function firebaseStore() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const db = F.initializeFirestore(app, {
    localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
  });
  const events = F.collection(db, 'events');
  const settingsDoc = F.doc(db, 'meta', 'settings');
  const store = {
    user: null,
    onAuth(cb) {
      A.getRedirectResult(auth).catch(() => {});
      A.onAuthStateChanged(auth, (u) => {
        store.user = u ? { email: u.email, name: (u.displayName || u.email).split(' ')[0] } : null;
        cb(store.user);
      });
    },
    async login() {
      const p = new A.GoogleAuthProvider();
      try { await A.signInWithPopup(auth, p); }
      catch (e) { if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') await A.signInWithRedirect(auth, p); else throw e; }
    },
    logout: () => A.signOut(auth),
    subscribe(cb, onErr) {
      const q = F.query(events, F.orderBy('start', 'desc'), F.limit(500));
      return F.onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
        store._pending = snap.metadata.hasPendingWrites || snap.metadata.fromCache;
        store._syncCb?.(!store._pending);
        cb(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      }, onErr);
    },
    // Writes apply locally at once and sync in the background (also offline), so don't wait for the server.
    async add(ev) { const ref = F.doc(events); fire(F.setDoc(ref, { ...ev, by: store.user?.name || '' })); return ref.id; },
    async update(id, patch) { fire(F.updateDoc(F.doc(events, id), patch)); },
    async remove(id) { fire(F.deleteDoc(F.doc(events, id))); },
    subscribeSettings(cb) { F.onSnapshot(settingsDoc, (s) => cb(s.data() || {}), () => {}); },
    saveSettings: (s) => F.setDoc(settingsDoc, s, { merge: true }),
    onSync(cb) { store._syncCb = cb; },
    // Push with the app closed: register this phone with Firebase Cloud Messaging and save its token.
    // The server checker (scripts/check-feed.mjs) reads the tokens and sends.
    async enablePush(lang) {
      const M = await import(FB + 'firebase-messaging.js');
      if (!(await M.isSupported())) throw new Error('unsupported');
      const reg = await navigator.serviceWorker.ready;
      const token = await M.getToken(M.getMessaging(app), { vapidKey: firebaseConfig.vapidKey || undefined, serviceWorkerRegistration: reg });
      if (!token) throw new Error('no-token');
      await F.setDoc(F.doc(db, 'tokens', token), { email: store.user?.email || '', lang, ua: navigator.userAgent.slice(0, 120), updatedAt: Date.now() }, { merge: true });
      localStorage.setItem('fcmToken', token);
      return token;
    },
    async disablePush() {
      const token = localStorage.getItem('fcmToken'); localStorage.removeItem('fcmToken');
      if (token) { try { await F.deleteDoc(F.doc(db, 'tokens', token)); } catch {} }
      try { const M = await import(FB + 'firebase-messaging.js'); await M.deleteToken(M.getMessaging(app)); } catch {}
    },
  };
  return store;
}
