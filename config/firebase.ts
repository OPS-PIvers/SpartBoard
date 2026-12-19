import { initializeApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  connectAuthEmulator,
  GoogleAuthProvider,
  Auth,
} from 'firebase/auth';
import {
  Firestore,
  connectFirestoreEmulator,
  disableNetwork,
  initializeFirestore,
} from 'firebase/firestore';
import { getStorage, FirebaseStorage } from 'firebase/storage';
import { getFunctions, Functions } from 'firebase/functions';
import { isViewAsTab } from '@/utils/viewAsTab';

const apiKey = import.meta.env.VITE_FIREBASE_API_KEY as string | undefined;

export const isConfigured = !!apiKey;

const isLocalhostOrigin =
  typeof window !== 'undefined' &&
  /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/.test(window.location.hostname);

export const isAuthBypass =
  import.meta.env.VITE_AUTH_BYPASS === 'true' && isLocalhostOrigin;

export const isEmulatorBackend =
  import.meta.env.VITE_FIREBASE_EMULATORS === 'true' &&
  isAuthBypass &&
  !import.meta.env.PROD;

let app: FirebaseApp;
let auth: Auth;
let db: Firestore;
let storage: FirebaseStorage;
let functions: Functions;
let googleProvider: GoogleAuthProvider;
let driveConsentProvider: GoogleAuthProvider;

export const GOOGLE_DRIVE_FILE_SCOPE =
  'https://www.googleapis.com/auth/drive.file';

export const GOOGLE_OAUTH_SCOPES = [GOOGLE_DRIVE_FILE_SCOPE];

export const GOOGLE_SHEETS_SCOPE =
  'https://www.googleapis.com/auth/spreadsheets';
export const GOOGLE_CALENDAR_READONLY_SCOPE =
  'https://www.googleapis.com/auth/calendar.readonly';

if (isConfigured) {
  const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string,
    messagingSenderId: import.meta.env
      .VITE_FIREBASE_MESSAGING_SENDER_ID as string,
    appId: import.meta.env.VITE_FIREBASE_APP_ID as string,
  };

  app = initializeApp(firebaseConfig);
  auth = isViewAsTab
    ? initializeAuth(app, { persistence: inMemoryPersistence })
    : getAuth(app);
  db = initializeFirestore(app, {
    ignoreUndefinedProperties: true,
    experimentalForceLongPolling: true,
  });
  if (isEmulatorBackend) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', {
      disableWarnings: true,
    });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  if (
    import.meta.env.DEV &&
    isAuthBypass &&
    import.meta.env.VITE_FIREBASE_PROJECT_ID === 'dummy'
  )
    void disableNetwork(db);
  storage = getStorage(app);
  functions = getFunctions(app, 'us-central1');
  googleProvider = new GoogleAuthProvider();
  GOOGLE_OAUTH_SCOPES.forEach((scope) => googleProvider.addScope(scope));
  googleProvider.setCustomParameters({ prompt: 'select_account' });
  driveConsentProvider = new GoogleAuthProvider();
  GOOGLE_OAUTH_SCOPES.forEach((scope) => driveConsentProvider.addScope(scope));
  driveConsentProvider.setCustomParameters({ prompt: 'consent' });
} else {
  auth = {
    currentUser: null,
    onAuthStateChanged: () => {
      return () => {
        /* no-op */
      };
    },
    signOut: async () => {
      /* no-op */
    },
    signInWithPopup: async () => {
      /* no-op */
    },
  } as unknown as Auth;

  db = {} as unknown as Firestore;
  storage = {} as unknown as FirebaseStorage;
  functions = {} as unknown as Functions;
  googleProvider = {} as unknown as GoogleAuthProvider;
  driveConsentProvider = {} as unknown as GoogleAuthProvider;
  console.warn('Firebase is not configured. Missing VITE_FIREBASE_API_KEY.');
}

export { auth, db, storage, functions, googleProvider, driveConsentProvider };
