// This config is public by design: it identifies the project, it doesn't grant access.
// Access is enforced by sign-in plus the rules in firestore.rules.
// Shared by the app (src/firebase.ts) and the import script (scripts/import-mstodo.ts).
export const firebaseConfig = {
  apiKey: 'AIzaSyDLyFUPDtgxwYia99KaP7cXLiW1qV-alUE',
  authDomain: 'strabido.firebaseapp.com',
  projectId: 'strabido',
  storageBucket: 'strabido.firebasestorage.app',
  messagingSenderId: '225438037987',
  appId: '1:225438037987:web:3307f20be82611599612d6',
};
