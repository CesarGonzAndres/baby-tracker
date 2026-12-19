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
    async loadFamily() { return { id: 'local' }; },
    async createFamily() {}, async joinFamily() {},
    async inviteCode() { return 'LOCAL000'; }, async newInviteCode() { return 'LOCAL000'; },
    async members() { return [{ uid: 'local', name: 'Test', role: 'papa' }]; },
    async plan() { return { plan: 'demo', trialEndsAt: Date.now() + 7 * 864e5 }; },
    async leaveFamily() {}, async deleteAccount() {},
    async hasLegacy() { return false; }, async importLegacy() {},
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
  // Data lives in families/{fid}/events and families/{fid}/meta/settings; a user points at their family via users/{uid}.
  let fid = null;
  const me = () => auth.currentUser;
  const fam = (...p) => F.doc(db, 'families', fid, ...p);
  const eventsCol = () => F.collection(db, 'families', fid, 'events');
  const settingsDoc = () => fam('meta', 'settings');
  const memberData = (extra = {}) => ({ email: me().email, name: (me().displayName || me().email).split(' ')[0], joinedAt: Date.now(), ...extra });
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
  const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
  const batched = async (refs, fn) => { // Firestore batches hold up to 500 writes
    for (let i = 0; i < refs.length; i += 400) { const b = F.writeBatch(db); refs.slice(i, i + 400).forEach((r) => fn(b, r)); await b.commit(); }
  };

  const store = {
    user: null,
    onAuth(cb) {
      A.getRedirectResult(auth).catch(() => {});
      A.onAuthStateChanged(auth, (u) => {
        if (!u) fid = null;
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

    // ----- family -----
    async loadFamily() {
      const u = await F.getDoc(F.doc(db, 'users', me().uid));
      const id = u.exists() ? u.data().familyId : null;
      if (!id) return null;
      try { await F.getDoc(F.doc(db, 'families', id)); } // fails with permission-denied if we are no longer a member
      catch (e) { if (e.code === 'permission-denied') { await F.deleteDoc(F.doc(db, 'users', me().uid)); return null; } throw e; }
      fid = id; return { id };
    },
    async createFamily(babyName, role) {
      const id = F.doc(F.collection(db, 'families')).id, uid = me().uid;
      const b = F.writeBatch(db);
      b.set(F.doc(db, 'families', id), { ownerUid: uid, createdAt: Date.now(), plan: 'demo', trialEndsAt: Date.now() + 7 * 864e5 });
      b.set(F.doc(db, 'families', id, 'roles', role), { uid });
      b.set(F.doc(db, 'families', id, 'members', uid), memberData({ role }));
      b.set(F.doc(db, 'users', uid), { familyId: id });
      await b.commit(); // exists() in rules sees the state before a batch, so settings go in a second write
      fid = id;
      await F.setDoc(settingsDoc(), { babyName: babyName || '' }, { merge: true });
    },
    async joinFamily(code) {
      code = (code || '').trim().toUpperCase();
      let inv;
      try { inv = await F.getDoc(F.doc(db, 'invites', code)); } catch { inv = null; }
      if (!code || !inv?.exists()) throw Object.assign(new Error('invalid-code'), { code: 'invalid-code' });
      const id = inv.data().familyId, uid = me().uid;
      const role = inv.data().role === 'papa' ? 'mama' : 'papa'; // the invite carries the creator's seat; we take the other
      const b = F.writeBatch(db);
      b.set(F.doc(db, 'families', id, 'roles', role), { uid });
      b.set(F.doc(db, 'families', id, 'members', uid), memberData({ code, role }));
      b.set(F.doc(db, 'users', uid), { familyId: id });
      try { await b.commit(); }
      catch (e) { if (e.code === 'permission-denied') throw Object.assign(new Error('family-full'), { code: 'family-full' }); throw e; }
      fid = id;
    },
    async inviteCode() {
      const f = await F.getDoc(fam());
      if (f.data().inviteCode) return f.data().inviteCode;
      return store.newInviteCode();
    },
    async newInviteCode() {
      const f = await F.getDoc(fam()), old = f.data().inviteCode, code = makeCode();
      const mine = (await store.members()).find((m) => m.uid === me().uid);
      const b = F.writeBatch(db);
      b.set(F.doc(db, 'invites', code), { familyId: fid, createdBy: me().uid, role: mine?.role || 'papa' });
      b.update(fam(), { inviteCode: code });
      if (old) b.delete(F.doc(db, 'invites', old));
      await b.commit();
      return code;
    },
    async plan() { const f = (await F.getDoc(fam())).data(); return { plan: f.plan || 'demo', trialEndsAt: f.trialEndsAt || null }; },
    async members() {
      const snap = await F.getDocs(F.collection(db, 'families', fid, 'members'));
      return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
    },
    // Leave the family. The last one out takes the baby's data with them (nothing is left orphaned).
    async leaveFamily() {
      const uid = me().uid;
      const ms = await store.members();
      if (ms.length <= 1) {
        const evs = await F.getDocs(eventsCol());
        await batched(evs.docs.map((d) => d.ref), (b, r) => b.delete(r));
        const f = await F.getDoc(fam());
        await F.deleteDoc(settingsDoc());
        if (f.data()?.inviteCode) await F.deleteDoc(F.doc(db, 'invites', f.data().inviteCode));
        await F.deleteDoc(fam()); // the family doc goes before our membership, which the rule depends on
      }
      const mine = ms.find((m) => m.uid === uid);
      await F.deleteDoc(fam('members', uid));
      if (mine?.role) await F.deleteDoc(fam('roles', mine.role));
      await F.deleteDoc(F.doc(db, 'users', uid));
      fid = null;
    },
    async deleteAccount() {
      if (fid) await store.leaveFamily();
      const u = me();
      try { await A.deleteUser(u); }
      catch (e) {
        if (e.code !== 'auth/requires-recent-login') throw e;
        await A.reauthenticateWithPopup(u, new A.GoogleAuthProvider());
        await A.deleteUser(u);
      }
    },

    // ----- one-time import of the v1 data (only the original two accounts can read it) -----
    async hasLegacy() {
      try { return !(await F.getDocs(F.query(F.collection(db, 'events'), F.limit(1)))).empty; } catch { return false; }
    },
    async importLegacy() {
      const evs = await F.getDocs(F.collection(db, 'events'));
      await batched(evs.docs, (b, d) => b.set(F.doc(db, 'families', fid, 'events', d.id), d.data()));
      const s = await F.getDoc(F.doc(db, 'meta', 'settings'));
      if (s.exists()) await F.setDoc(settingsDoc(), s.data(), { merge: true });
    },

    // ----- data -----
    subscribe(cb, onErr) {
      const q = F.query(eventsCol(), F.orderBy('start', 'desc'), F.limit(500));
      return F.onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
        store._pending = snap.metadata.hasPendingWrites || snap.metadata.fromCache;
        store._syncCb?.(!store._pending);
        cb(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      }, onErr);
    },
    // Writes apply locally at once and sync in the background (also offline), so don't wait for the server.
    async add(ev) { const ref = F.doc(eventsCol()); fire(F.setDoc(ref, { ...ev, by: store.user?.name || '' })); return ref.id; },
    async update(id, patch) { fire(F.updateDoc(F.doc(eventsCol(), id), patch)); },
    async remove(id) { fire(F.deleteDoc(F.doc(eventsCol(), id))); },
    subscribeSettings(cb) { return F.onSnapshot(settingsDoc(), (s) => cb(s.data() || {}), () => {}); },
    saveSettings: (s) => F.setDoc(settingsDoc(), s, { merge: true }),
    onSync(cb) { store._syncCb = cb; },
  };
  return store;
}
