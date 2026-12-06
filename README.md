# Baby tracker

Installable web app (PWA). Shared in real time through Firebase (Firestore + Google sign-in).

- `public/` is the whole app (no build step). Open `public/index.html` through any static server.
- With an empty `public/firebase-config.js` the app runs in test mode (data on this device only).
- `firestore.rules`: put the two parents' emails in the list, then paste into Firebase console > Firestore > Rules.

Deployed to GitHub Pages by `.github/workflows/pages.yml` on every push to `main`.
