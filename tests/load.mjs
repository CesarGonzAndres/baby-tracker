// Load test against the Firestore emulator with the real security rules on.
//   npx firebase-tools emulators:exec --only firestore --project demo-load "node tests/load.mjs 300"
// Seeds N families (2 parents, 1 child, 14 days of entries each), then every family "opens the app" and logs 30 entries at once.
// It checks that nothing is denied or fails under that burst, counts the documents read, and turns that into a cost estimate.
// The emulator says nothing about production latency or billing: treat the cost lines as arithmetic, not measurement.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { doc, setDoc, getDoc, getDocs, collection, query, where, orderBy, writeBatch } from 'firebase/firestore';

const N = +process.argv[2] || 200, DAYS = 14, PER_DAY = 25, WRITES = 30;
const env = await initializeTestEnvironment({
  projectId: 'demo-load',
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
});
const now = Date.now(), types = ['sleep', 'bottle', 'diaper', 'nursing'];
let t0 = Date.now();
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  for (let f = 0; f < N; f++) {
    let b = writeBatch(db), n = 0;
    const flush = async () => { await b.commit(); b = writeBatch(db); n = 0; };
    b.set(doc(db, `families/f${f}`), { ownerUid: `a${f}`, plan: 'annual', trialEndsAt: 1, planEndsAt: now + 864e5 * 300, createdAt: now });
    b.set(doc(db, `families/f${f}/members/a${f}`), { role: 'papa', name: 'A' });
    b.set(doc(db, `families/f${f}/members/b${f}`), { role: 'mama', name: 'B' });
    b.set(doc(db, `families/f${f}/babies/k`), { name: 'Bebé', createdAt: now });
    b.set(doc(db, `families/f${f}/babies/k/meta/settings`), { babyName: 'Bebé' });
    b.set(doc(db, `users/a${f}`), { familyId: `f${f}` });
    for (let i = 0; i < DAYS * PER_DAY; i++) {
      b.set(doc(db, `families/f${f}/babies/k/events/e${i}`), { type: types[i % 4], start: now - i * 3.4e6, end: now - i * 3.4e6, by: 'A' });
      if (++n >= 400) await flush();
    }
    await flush();
  }
});
console.log(`seeded ${N} families (${N * (DAYS * PER_DAY + 7)} docs) in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

let reads = 0, failures = 0;
const lat = [];
const open = async (f) => {
  const s = Date.now();
  const db = env.authenticatedContext(`a${f}`, { email: `a${f}@x.com`, email_verified: true }).firestore();
  try {
    await getDoc(doc(db, `users/a${f}`)); reads++;
    await getDoc(doc(db, `families/f${f}`)); reads++;
    await getDocs(collection(db, `families/f${f}/babies`)); reads++;
    const ev = await getDocs(query(collection(db, `families/f${f}/babies/k/events`), where('start', '>=', now - DAYS * 864e5), orderBy('start', 'desc')));
    reads += ev.size;
    await getDoc(doc(db, `families/f${f}/babies/k/meta/settings`)); reads++;
    await getDocs(collection(db, `families/f${f}/members`)); reads += 2;
    for (let i = 0; i < WRITES; i++) {
      await setDoc(doc(db, `families/f${f}/babies/k/events/n${i}`), { type: 'diaper', start: now + i, end: now + i, kind: 'pee', by: 'A' });
    }
  } catch (e) { failures++; if (failures < 4) console.log('failure:', e.message.slice(0, 160)); }
  lat.push(Date.now() - s);
};
t0 = Date.now();
await Promise.all(Array.from({ length: N }, (_, f) => open(f)));
lat.sort((a, b) => a - b);
const p = (q) => lat[Math.min(lat.length - 1, Math.floor(lat.length * q))];
console.log(`${N} families opened the app and logged ${WRITES} entries at once in ${((Date.now() - t0) / 1000).toFixed(1)}s: failures ${failures}, p50 ${p(0.5)} ms, p95 ${p(0.95)} ms`);

const perOpen = reads / N, rulesReadsPerWrite = 3; // member check + plan lookup + kill-switch lookup, at most
console.log(`documents read per cold app open: ${perOpen.toFixed(0)}; writes per day: ${WRITES}`);
for (const opens of [3, 10]) {
  const readsDay = perOpen * opens + WRITES * rulesReadsPerWrite, month = readsDay * 30;
  const cost = (fam) => (fam * month / 1e5) * 0.06 + (fam * WRITES * 30 / 1e5) * 0.18;
  console.log(`  ${opens} cold opens/day: ~${readsDay.toFixed(0)} reads/family/day; 1,000 families ~ US$${cost(1000).toFixed(0)}/month, 10,000 families ~ US$${cost(10000).toFixed(0)}/month (assumes US$0.06 per 100k reads and US$0.18 per 100k writes: check your region's prices)`);
}
await env.cleanup();
process.exit(failures ? 1 : 0);
