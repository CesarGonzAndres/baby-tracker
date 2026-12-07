# Baby tracker

Installable web app (PWA). Shared in real time through Firebase (Firestore + Google sign-in).

- `public/` is the whole app (no build step). Open `public/index.html` through any static server.
- With an empty `public/firebase-config.js` the app runs in test mode (data on this device only).
- `firestore.rules`: put the two parents' emails in the list, then paste into Firebase console > Firestore > Rules.

Deployed to GitHub Pages by `.github/workflows/pages.yml` on every push to `main`.

## Feeding alerts with the app closed

`.github/workflows/feed-alerts.yml` runs `scripts/check-feed.mjs` every ~10 minutes (GitHub may delay runs a few minutes).
It reads Firestore, and when it is time to feed it sends a push (Firebase Cloud Messaging) to every phone that turned alerts on.
Phones register their token in the `tokens` collection from Settings; the service worker (`public/sw.js`) shows the notification.

One-time setup (needs the Firebase project owner):
1. Firebase console > Project settings > Service accounts > **Generate new private key** (downloads a JSON file).
2. GitHub repo > Settings > Secrets and variables > Actions > **New repository secret**, name `FIREBASE_SERVICE_ACCOUNT`, value = the whole JSON file.
3. Delete the downloaded JSON from your computer.

Test: Actions > "Feeding alerts" > Run workflow > tick "Send a test notification".
GitHub pauses scheduled workflows after 60 days without repository activity; re-enable them in the Actions tab if that happens.
