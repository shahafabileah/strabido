import { initializeApp } from 'firebase/app';
import { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';

// This config is public by design: it identifies the project, it doesn't grant access.
// Access is enforced by sign-in plus the rules in firestore.rules.
const firebaseConfig = {
  apiKey: 'AIzaSyDLyFUPDtgxwYia99KaP7cXLiW1qV-alUE',
  authDomain: 'strabido.firebaseapp.com',
  projectId: 'strabido',
  storageBucket: 'strabido.firebasestorage.app',
  messagingSenderId: '225438037987',
  appId: '1:225438037987:web:3307f20be82611599612d6',
};

export const app = initializeApp(firebaseConfig);

// Session is kept on the device so the app opens signed in, even offline.
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
});

// Local-first: everything you've seen is cached in IndexedDB, reads come from the
// cache instantly, and writes made offline are queued and sent when back online.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
