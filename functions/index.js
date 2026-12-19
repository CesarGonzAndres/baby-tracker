import { onRequest, onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { timingSafeEqual } from 'node:crypto';
import { planFromEvent } from './plan.js';

initializeApp();
const db = getFirestore();
const REGION = 'southamerica-west1';
// Set with: firebase functions:secrets:set REVENUECAT_WEBHOOK_AUTH   (same value goes in RevenueCat > Webhooks > Authorization header)
const webhookAuth = defineSecret('REVENUECAT_WEBHOOK_AUTH');
// Cost and abuse caps: a flood of calls can never scale past these many copies.
const LIMITS = { region: REGION, maxInstances: 10, timeoutSeconds: 30, memory: '256MiB' };
// Flip to true (and register App Check in the Firebase console) so only the genuine app can call deleteAccount.
const ENFORCE_APP_CHECK = false;
const same = (a = '', b = '') => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

// RevenueCat calls this on every purchase, renewal, cancellation and expiration. It is the ONLY thing that writes a paid plan.
export const revenuecatWebhook = onRequest({ ...LIMITS, secrets: [webhookAuth] }, async (req, res) => {
  if (req.method !== 'POST' || !same(req.get('Authorization') || '', webhookAuth.value())) { res.status(401).send('no'); return; }
  const r = planFromEvent(req.body?.event);
  if (!r) { res.status(200).send('ignored'); return; }
  const ref = db.doc(`families/${r.familyId}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return; // unknown family (e.g. a test purchase): nothing to update
    if ((snap.data().planEventMs || 0) > r.patch.planEventMs) return; // an older event arriving late
    const patch = Object.fromEntries(Object.entries(r.patch).filter(([, v]) => v !== undefined));
    tx.update(ref, patch);
  });
  res.status(200).send('ok');
});

// Deletes the caller's account. The last person in a family takes the whole family (children, entries, invite) with them.
export const deleteAccount = onCall({ ...LIMITS, maxInstances: 5, enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  // A stolen or left-over session must not be able to wipe an account: require a sign-in from the last 10 minutes.
  if (Date.now() / 1000 - (request.auth.token.auth_time || 0) > 600) throw new HttpsError('failed-precondition', 'recent-login-required');
  const userRef = db.doc(`users/${uid}`);
  const fid = (await userRef.get()).data()?.familyId;
  if (fid) {
    const fam = db.doc(`families/${fid}`);
    const members = await fam.collection('members').get();
    const mine = members.docs.find((d) => d.id === uid);
    if (members.size <= 1) {
      const code = (await fam.get()).data()?.inviteCode;
      if (code) await db.doc(`invites/${code}`).delete();
      await db.recursiveDelete(fam); // family doc + every subcollection (members, roles, babies/*/events, meta)
    } else if (mine) {
      const role = mine.data().role;
      await mine.ref.delete();
      if (role) await fam.collection("roles").doc(role).delete();
    }
  }
  await userRef.delete().catch(() => {});
  await getAuth().deleteUser(uid);
  return { ok: true };
});
