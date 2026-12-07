// Firebase web config. These values are public by design; access is controlled by firestore.rules.
// Leave apiKey empty to run in local test mode (data stays on this device only).
export const firebaseConfig = {
  apiKey: 'AIzaSyBzziK14zyZV03qJIrxf_N5jlQsdBmCGxY',
  authDomain: 'baby-tracker-fcf81.firebaseapp.com',
  projectId: 'baby-tracker-fcf81',
  appId: '1:845494667791:web:dc82257604b71eb2e4717a',
  // Public Web Push key (Firebase console > Cloud Messaging > Web push certificates). Not a secret.
  vapidKey: 'BAA14xmpRVtVFKPSuVgxE5owbpG4pXp9ptxDfjCzftmbjQi87y0xeeYsKU2AKGfGLpZeRfSAv7B_q3MshrBrnCI',
};
