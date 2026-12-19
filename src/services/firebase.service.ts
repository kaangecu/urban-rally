/**
 * Firebase Initialization and Configuration
 * Handles Firebase app initialization with offline persistence
 */

import { initializeApp } from 'firebase/app';
import type { FirebaseApp } from 'firebase/app';
import { 
  getAuth, 
  signInAnonymously,
  connectAuthEmulator
} from 'firebase/auth';
import type { Auth } from 'firebase/auth';
import { 
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  connectFirestoreEmulator
} from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import type { Functions } from 'firebase/functions';
import type { FirebaseStorage } from 'firebase/storage';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { resolveFirebaseConfig } from '../config/environment';
import { appCheckSetup } from '../config/appCheck';

// Firebase instances
let app: FirebaseApp;
let auth: Auth;
let db: Firestore;
let storage: FirebaseStorage;
let functions: Functions;

/**
 * Initialize Firebase with offline persistence
 * This MUST be called before any Firebase operations
 */
export const initializeFirebase = async (): Promise<void> => {
  try {
    const useEmulator = import.meta.env.DEV && import.meta.env.VITE_USE_EMULATOR === 'true';

    // Staging and production builds carry their own project; the emulators
    // run as a demo- project that can never reach a real service (H1)
    app = initializeApp(resolveFirebaseConfig(import.meta.env, useEmulator ? 'development' : import.meta.env.MODE));

    // Before any other Firebase call, so every request carries a token (H4)
    const appCheck = appCheckSetup(import.meta.env, { dev: import.meta.env.DEV, emulator: useEmulator });
    if (appCheck) {
      if (appCheck.debugToken) {
        (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string }).FIREBASE_APPCHECK_DEBUG_TOKEN = appCheck.debugToken;
      }
      initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(appCheck.siteKey), isTokenAutoRefreshEnabled: true });
    }
    
    // Signed in across reloads: getAuth keeps the session in IndexedDB (or
    // localStorage) by default, and picks up a session saved in either
    auth = getAuth(app);

    // Offline-first: documents are cached in IndexedDB and shared by every
    // open tab (replaces the deprecated enableIndexedDbPersistence, which
    // worked in the first tab only). Browsers without IndexedDB fall back to memory.
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
    
    // Initialize Storage
    storage = getStorage(app);

    // Same region as the functions (functions/src/index.ts)
    functions = getFunctions(app, 'europe-west3');

    // Connect to the local emulators in development (npm run emulators)
    if (useEmulator) {
      connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
      connectFirestoreEmulator(db, 'localhost', 8080);
      connectStorageEmulator(storage, 'localhost', 9199);
      connectFunctionsEmulator(functions, 'localhost', 5001);
      console.log('🔧 Connected to Auth, Firestore, Storage and Functions emulators');
    }

    console.log('✅ Firebase initialized successfully');
  } catch (error) {
    console.error('❌ Firebase initialization failed:', error);
    throw error;
  }
};

/**
 * Get Firebase Auth instance
 */
export const getFirebaseAuth = (): Auth => {
  if (!auth) {
    throw new Error('Firebase not initialized. Call initializeFirebase() first.');
  }
  return auth;
};

/**
 * Get Firestore instance
 */
export const getFirebaseFirestore = (): Firestore => {
  if (!db) {
    throw new Error('Firebase not initialized. Call initializeFirebase() first.');
  }
  return db;
};

/**
 * Get Firebase Storage instance
 */
export const getFirebaseStorage = (): FirebaseStorage => {
  if (!storage) {
    throw new Error('Firebase not initialized. Call initializeFirebase() first.');
  }
  return storage;
};

/**
 * Get Cloud Functions instance (europe-west3)
 */
export const getFirebaseFunctions = (): Functions => {
  if (!functions) {
    throw new Error('Firebase not initialized. Call initializeFirebase() first.');
  }
  return functions;
};

/**
 * Sign in anonymously (used for team code authentication)
 */
export const signInAnonymousUser = async (): Promise<string> => {
  const auth = getFirebaseAuth();
  const result = await signInAnonymously(auth);
  return result.user.uid;
};

/**
 * Check if user is authenticated
 */
export const isAuthenticated = (): boolean => {
  const auth = getFirebaseAuth();
  return !!auth.currentUser;
};

/**
 * Get current user UID
 */
export const getCurrentUserId = (): string | null => {
  const auth = getFirebaseAuth();
  return auth.currentUser?.uid || null;
};

export { app, auth, db, storage };
