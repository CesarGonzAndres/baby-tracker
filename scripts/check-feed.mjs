// Runs every ~10 minutes on GitHub Actions (free). If it is time for the baby to eat and nobody has been told yet,
// it sends a push to every registered phone. It needs one secret: FIREBASE_SERVICE_ACCOUNT (see README).
// Set TEST_PUSH=true to send a test notification instead.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { pushDecision } from '../public/feed.js';

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) { console.log('FIREBASE_SERVICE_ACCOUNT is not set yet: nothing to do.'); process.exit(0); }

initializeApp({ credential: cert(JSON.parse(raw)) });
const db = getFirestore();
const now = Date.now();
const MIN = 60000;
const dur = (ms) => { const m = Math.round(ms / MIN); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`; };
const clock = (ts, tz, lang) => new Date(ts).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', timeZone: tz || undefined });

const TEXT = {
  es: { title: (n) => `${n}: toca comer`, body: (t, at) => `Pasaron ${t} desde la última toma (${at}).`, test: 'Prueba de avisos', testBody: 'Si ves esto, los avisos con la app cerrada funcionan.' },
  en: { title: (n) => `${n}: time to eat`, body: (t, at) => `${t} since the last feed (${at}).`, test: 'Alert test', testBody: 'If you see this, alerts with the app closed work.' },
};

async function send(tokenDocs, build) {
  let sent = 0;
  for (const lang of ['es', 'en']) {
    const docs = tokenDocs.filter((d) => (d.data().lang === 'en' ? 'en' : 'es') === lang);
    if (!docs.length) continue;
    const { title, body } = build(lang);
    const res = await getMessaging().sendEachForMulticast({
      tokens: docs.map((d) => d.id),
      data: { title, body, tag: 'feed' }, // data-only: the service worker shows it
      webpush: { headers: { Urgency: 'high', TTL: '7200' } },
    });
    sent += res.successCount;
    // Forget phones that no longer exist.
    await Promise.all(res.responses.map((r, i) => {
      const code = r.error?.code;
      if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') return docs[i].ref.delete();
      if (r.error) console.log('send error:', code);
    }));
  }
  return sent;
}

const tokens = (await db.collection('tokens').get()).docs;
console.log(`registered phones: ${tokens.length}`);

if (process.env.TEST_PUSH === 'true') {
  const n = await send(tokens, (lang) => ({ title: TEXT[lang].test, body: TEXT[lang].testBody }));
  console.log(`test push delivered to ${n} phone(s)`);
  process.exit(0);
}

const settings = (await db.doc('meta/settings').get()).data() || {};
const pushRef = db.doc('meta/push');
const pushState = (await pushRef.get()).data() || {};
const events = (await db.collection('events').orderBy('start', 'desc').limit(40).get()).docs.map((d) => d.data());
const d = pushDecision(events, settings, pushState, now);
console.log(`decision: ${d.send ? 'SEND' : 'skip'} (${d.why})`);
if (!d.send) process.exit(0);
if (!tokens.length) { console.log('no phone has alerts turned on yet'); process.exit(0); }

const name = settings.babyName || (settings.lang === 'en' ? 'Baby' : 'Bebé');
const n = await send(tokens, (lang) => ({
  title: TEXT[lang].title(name),
  body: TEXT[lang].body(dur(now - d.st.lastStart), clock(d.st.lastStart, settings.tz, lang)),
}));
console.log(`delivered to ${n} phone(s)`);
if (n > 0) await pushRef.set({ notifiedFor: d.st.lastStart, at: now });
