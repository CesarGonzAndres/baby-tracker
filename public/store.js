// Data layer. Two backends with the same shape:
//  - Firebase (shared, real time) when firebase-config.js has an apiKey
//  - Local (this device only) for testing before Firebase is set up
// Event: { id, type: 'sleep'|'nursing'|'bottle'|'diaper', start: ms, end: ms|null,
//          side?: 'L'|'R', ml?: number, kind?: 'pee'|'poo'|'both', by?: string }
import { firebaseConfig } from './firebase-config.js';
import { appConfig } from './app-config.js';

const FB = 'https://www.gstatic.com/firebasejs/13.4.0/';
export const RECENT_DAYS = 14;
export const isLocal = !firebaseConfig.apiKey;

export async function createStore() {
  return isLocal ? localStore() : firebaseStore();
}

function localStore() {
  const listeners = new Set(), setListeners = new Set(), babyListeners = new Set();
  const readBabies = () => JSON.parse(localStorage.getItem('bt-babies') || '[{"id":"b1","name":""}]');
  const writeBabies = (bs) => { localStorage.setItem('bt-babies', JSON.stringify(bs)); babyListeners.forEach(cb => cb(bs)); };
  let bid = localStorage.getItem('bt-bid') || 'b1';
  // the first child keeps the original keys so earlier local data still shows
  const KEY = () => bid === 'b1' ? 'bt-events' : 'bt-events-' + bid, SKEY = () => bid === 'b1' ? 'bt-settings' : 'bt-settings-' + bid;
  const read = () => JSON.parse(localStorage.getItem(KEY()) || '[]');
  const write = (evs) => { localStorage.setItem(KEY(), JSON.stringify(evs)); emit(); };
  const emit = () => { const evs = read().sort((a, b) => b.start - a.start); listeners.forEach(cb => cb(evs)); };
  const readSet = () => JSON.parse(localStorage.getItem(SKEY()) || '{}');
  window.addEventListener('storage', (e) => { if (e.key === KEY()) emit(); if (e.key === SKEY()) setListeners.forEach(cb => cb(readSet())); });
  return {
    user: { email: 'local', name: 'Test', verified: true },
    onAuth(cb) { cb(this.user); },
    async login() {}, async loginApple() {}, async logout() {},
    subscribe(cb, onErr) { listeners.add(cb); emit(); return () => listeners.delete(cb); },
    async add(ev) { const id = crypto.randomUUID(); const evs = read(); evs.push({ ...ev, id, by: 'Test' }); write(evs); return id; },
    async update(id, patch) { write(read().map(e => e.id === id ? { ...e, ...patch } : e)); },
    async remove(id) { write(read().filter(e => e.id !== id)); },
    subscribeSettings(cb) { setListeners.add(cb); cb(readSet()); return () => setListeners.delete(cb); },
    async saveSettings(s) {
      const v = { ...readSet(), ...s }; localStorage.setItem(SKEY(), JSON.stringify(v)); setListeners.forEach(cb => cb(v));
      if (s.babyName !== undefined) writeBabies(readBabies().map(x => x.id === bid ? { ...x, name: s.babyName } : x));
    },
    onSync() {},
    // children
    subscribeBabies(cb) { babyListeners.add(cb); cb(readBabies()); return () => babyListeners.delete(cb); },
    get babyId() { return bid; },
    setBaby(id) { bid = id; localStorage.setItem('bt-bid', id); },
    async addBaby(name) { const id = crypto.randomUUID().slice(0, 8); writeBabies([...readBabies(), { id, name }]); localStorage.setItem('bt-settings-' + id, JSON.stringify({ babyName: name })); return id; },
    async loadFamily() { return { id: 'local' }; },
    async createFamily() {}, async joinFamily() {},
    async inviteCode() { return 'LOCAL000'; }, async newInviteCode() { return 'LOCAL000'; },
    async members() { return [{ uid: 'local', name: 'Test', role: 'papa' }]; },
    async plan() { return { plan: 'free' }; },
    subscribePlan(cb) { cb({ plan: 'free' }); return () => {}; },
    familyId() { return 'local'; },
    async loginEmail() {}, async signUpEmail() {}, async resendVerification() {}, async refreshUser() { return this.user; }, async controls() { return {}; }, async resetPassword() {}, async saveConsent() {},
    async allEvents() { return read().sort((a, b) => b.start - a.start); },
    async eventsBefore(ms) { return read().filter((e) => e.start < ms).sort((a, b) => b.start - a.start).slice(0, 100); },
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
  let bid = null; // the child being looked at; each child has its own events and settings
  const babyDoc = (id = bid) => fam('babies', id);
  const eventsCol = () => F.collection(db, 'families', fid, 'babies', bid, 'events');
  const settingsDoc = () => fam('babies', bid, 'meta', 'settings');
  const babiesCol = () => F.collection(db, 'families', fid, 'babies');
  const pickBaby = (list) => { const saved = localStorage.getItem('bid:' + fid); bid = list.find((b) => b.id === saved)?.id || list[0].id; };
  const memberData = (extra = {}) => ({ email: me().email, name: (me().displayName || me().email).split(' ')[0], joinedAt: Date.now(), ...extra });
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
  const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
  const batched = async (refs, fn) => { // Firestore batches hold up to 500 writes
    for (let i = 0; i < refs.length; i += 400) { const b = F.writeBatch(db); refs.slice(i, i + 400).forEach((r) => fn(b, r)); await b.commit(); }
  };

  const store = {
    user: null,
    onAuth(cb) {
      A.getRedirectResult(auth).catch(() => {});
      A.onAuthStateChanged(auth, (u) => {
        if (!u) fid = null;
        // Password accounts must prove they own the email (stops someone registering a password on another person's address first).
        const verified = !!u && (u.emailVerified || u.providerData.some((p) => p.providerId !== 'password'));
        store.user = u ? { email: u.email, name: (u.displayName || u.email).split(' ')[0], verified } : null;
        cb(store.user);
      });
    },
    // Inside the Android/iOS app Google blocks sign-in popups in a WebView, so use the native sign-in (Capacitor plugin) and hand its token to Firebase.
    async login() {
      const native = window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.FirebaseAuthentication;
      if (native) {
        const r = await native.signInWithGoogle();
        await A.signInWithCredential(auth, A.GoogleAuthProvider.credential(r.credential?.idToken));
        return;
      }
      const p = new A.GoogleAuthProvider();
      try { await A.signInWithPopup(auth, p); }
      catch (e) { if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') await A.signInWithRedirect(auth, p); else throw e; }
    },
    // Sign in with Apple: required by the App Store whenever another social login (Google) is offered.
    async loginApple() {
      const r = await window.Capacitor.Plugins.FirebaseAuthentication.signInWithApple();
      await A.signInWithCredential(auth, new A.OAuthProvider('apple.com').credential({ idToken: r.credential?.idToken, rawNonce: r.credential?.nonce }));
    },
    async logout() {
      await window.Capacitor?.Plugins?.FirebaseAuthentication?.signOut?.().catch(() => {});
      await A.signOut(auth);
    },

    // ----- family -----
    async loadFamily() {
      const u = await F.getDoc(F.doc(db, 'users', me().uid));
      const id = u.exists() ? u.data().familyId : null;
      if (!id) return null;
      try { await F.getDoc(F.doc(db, 'families', id)); } // fails with permission-denied if we are no longer a member
      catch (e) { if (e.code === 'permission-denied') { await F.deleteDoc(F.doc(db, 'users', me().uid)); return null; } throw e; }
      fid = id;
      let babies = (await F.getDocs(babiesCol())).docs.map((d) => ({ id: d.id }));
      if (!babies.length) { const r = F.doc(babiesCol()); await F.setDoc(r, { name: '', createdAt: Date.now() }); babies = [{ id: r.id }]; }
      pickBaby(babies); return { id };
    },
    async createFamily(babyName, role) {
      const id = F.doc(F.collection(db, 'families')).id, uid = me().uid;
      const b = F.writeBatch(db);
      b.set(F.doc(db, 'families', id), { ownerUid: uid, createdAt: Date.now(), plan: 'demo', schemaVersion: 1, trialEndsAt: Date.now() + 7 * 864e5 });
      b.set(F.doc(db, 'families', id, 'roles', role), { uid });
      b.set(F.doc(db, 'families', id, 'members', uid), memberData({ role }));
      b.set(F.doc(db, 'users', uid), { familyId: id });
      await b.commit(); // exists() in rules sees the state before a batch, so settings go in a second write
      fid = id;
      const r = F.doc(babiesCol()); bid = r.id;
      await F.setDoc(r, { name: babyName || '', createdAt: Date.now() });
      await F.setDoc(settingsDoc(), { babyName: babyName || '' }, { merge: true });
      localStorage.setItem('bid:' + fid, bid);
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
      const babies = (await F.getDocs(babiesCol())).docs.map((d) => ({ id: d.id }));
      if (babies.length) pickBaby(babies);
    },
    async inviteCode() {
      const f = (await F.getDoc(fam())).data();
      if (f.inviteCode && f.inviteCode.length === 10 && (f.inviteExpiresAt || 0) > Date.now() + 864e5) return f.inviteCode; // still good for 24h+
      return store.newInviteCode();
    },
    async newInviteCode() {
      const f = await F.getDoc(fam()), old = f.data().inviteCode, code = makeCode();
      const mine = (await store.members()).find((m) => m.uid === me().uid);
      const b = F.writeBatch(db);
      const expiresAt = Date.now() + 7 * 864e5; // one week
      b.set(F.doc(db, 'invites', code), { familyId: fid, createdBy: me().uid, role: mine?.role || 'papa', expiresAt });
      b.update(fam(), { inviteCode: code, inviteExpiresAt: expiresAt });
      if (old) b.delete(F.doc(db, 'invites', old));
      await b.commit();
      return code;
    },
    async plan() { const f = (await F.getDoc(fam())).data(); return { plan: f.plan || 'demo', trialEndsAt: f.trialEndsAt || null, planEndsAt: f.planEndsAt || null }; },
    // Live: the server (RevenueCat webhook) changes the plan while the app is open.
    subscribePlan(cb) { return F.onSnapshot(fam(), (d) => { const f = d.data(); if (f) cb({ plan: f.plan || 'demo', trialEndsAt: f.trialEndsAt || null, planEndsAt: f.planEndsAt || null }); }, () => {}); },
    familyId() { return fid; },
    async eventsBefore(ms) { // next 100 older entries, whatever the gap
      const q = F.query(eventsCol(), F.where('start', '<', ms), F.orderBy('start', 'desc'), F.limit(100));
      return (await F.getDocs(q)).docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async allEvents() { return (await F.getDocs(F.query(eventsCol(), F.orderBy('start', 'desc')))).docs.map((d) => ({ id: d.id, ...d.data() })); },
    async controls() { try { return (await F.getDoc(F.doc(db, 'config', 'app'))).data() || {}; } catch { return {}; } }, // {minBuild, readOnly}
    async saveConsent() { await F.setDoc(F.doc(db, 'users', me().uid), { consentAt: Date.now() }, { merge: true }); },
    async loginEmail(email, pw) { await A.signInWithEmailAndPassword(auth, email, pw); },
    async signUpEmail(email, pw) { const c = await A.createUserWithEmailAndPassword(auth, email, pw); await A.sendEmailVerification(c.user); },
    async resendVerification() { await A.sendEmailVerification(me()); },
    async refreshUser() { await me().reload(); await me().getIdToken(true); store.user = { ...store.user, verified: me().emailVerified || me().providerData.some((p) => p.providerId !== 'password') }; return store.user; },
    async resetPassword(email) { await A.sendPasswordResetEmail(auth, email); },
    async members() {
      const snap = await F.getDocs(F.collection(db, 'families', fid, 'members'));
      return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
    },
    // Leave the family. The last one out takes the baby's data with them (nothing is left orphaned).
    async leaveFamily() {
      const uid = me().uid;
      const ms = await store.members();
      if (ms.length <= 1) {
        for (const bb of (await F.getDocs(babiesCol())).docs) {
          const evs = await F.getDocs(F.collection(db, 'families', fid, 'babies', bb.id, 'events'));
          await batched(evs.docs.map((d) => d.ref), (b, r) => b.delete(r));
          await F.deleteDoc(fam('babies', bb.id, 'meta', 'settings'));
          await F.deleteDoc(bb.ref);
        }
        const f = await F.getDoc(fam());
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
      if (appConfig.useServerFunctions) { // complete server-side delete (functions/index.js), also removes the sign-in itself
        const { getFunctions, httpsCallable } = await import(FB + 'firebase-functions.js');
        const call = () => httpsCallable(getFunctions(app, 'southamerica-west1'), 'deleteAccount')();
        try { await call(); }
        catch (e) { // needs a fresh sign-in: ask for it once, then retry
          if (!String(e.message).includes('recent-login-required')) throw e;
          await A.reauthenticateWithPopup(me(), new A.GoogleAuthProvider()); await me().getIdToken(true); await call();
        }
        fid = null; await A.signOut(auth).catch(() => {}); return;
      }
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
      const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])); // the rules only accept known fields
      await batched(evs.docs, (b, d) => b.set(F.doc(eventsCol(), d.id), pick(d.data(), ['type', 'start', 'end', 'side', 'ml', 'kind', 'by', 'mins', 'item']))); // into the first child
      const s = await F.getDoc(F.doc(db, 'meta', 'settings'));
      if (s.exists()) await F.setDoc(settingsDoc(), pick(s.data(), ['babyName', 'birthDate', 'nightFrom', 'nightTo', 'dimNight', 'dailyItems', 'screenTime', 'sex']), { merge: true });
    },

    // ----- data -----
    // Only the last 14 days are kept live (Home, Resumen); older entries are fetched in pages from History. Keeps reads (and cost) small.
    subscribe(cb, onErr) {
      const q = F.query(eventsCol(), F.where('start', '>=', Date.now() - RECENT_DAYS * 864e5), F.orderBy('start', 'desc'));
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
    async saveSettings(s) {
      await F.setDoc(settingsDoc(), s, { merge: true });
      if (s.babyName !== undefined) await F.setDoc(babyDoc(), { name: s.babyName }, { merge: true }); // keeps the child switcher label in step
    },
    // ----- children -----
    subscribeBabies(cb) { return F.onSnapshot(F.query(babiesCol(), F.orderBy('createdAt')), (snap) => cb(snap.docs.map((d) => ({ id: d.id, name: d.data().name || '' }))), () => {}); },
    get babyId() { return bid; },
    setBaby(id) { bid = id; localStorage.setItem('bid:' + fid, id); },
    async addBaby(name) {
      const r = F.doc(babiesCol());
      await F.setDoc(r, { name, createdAt: Date.now() });
      await F.setDoc(fam('babies', r.id, 'meta', 'settings'), { babyName: name });
      return r.id;
    },
    onSync(cb) { store._syncCb = cb; },
  };
  return store;
}
