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
  connectFirestoreEmulator,
  terminate,
  clearIndexedDbPersistence
} from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import type { Functions } from 'firebase/functions';
import type { FirebaseStorage } from 'firebase/storage';
import { firebaseConfig } from '../config/app.config';

// Firebase instances
let app: FirebaseApp;
let auth: Auth;
let db: Firestore;
let storage: FirebaseStorage;
let functions: Functions;
let useEmulator = false;

// Offline-first: documents are cached in IndexedDB and shared by every
// open tab (replaces the deprecated enableIndexedDbPersistence, which
// worked in the first tab only). Browsers without IndexedDB fall back to memory.
const startFirestore = () => {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  if (useEmulator) connectFirestoreEmulator(db, 'localhost', 8080);
};

/**
 * Initialize Firebase with offline persistence
 * This MUST be called before any Firebase operations
 */
export const initializeFirebase = async (): Promise<void> => {
  try {
    useEmulator = import.meta.env.DEV && import.meta.env.VITE_USE_EMULATOR === 'true';

    // The emulators run as a demo- project (npm run emulators), which can
    // never reach a real Firebase service. Auth needs some API key, so a
    // fresh clone without .env still starts
    app = initializeApp(
      useEmulator
        ? { ...firebaseConfig, apiKey: firebaseConfig.apiKey || 'demo-key', projectId: 'demo-urban-rally', storageBucket: 'demo-urban-rally.appspot.com' }
        : firebaseConfig
    );
    
    // Signed in across reloads: getAuth keeps the session in IndexedDB (or
    // localStorage) by default, and picks up a session saved in either
    auth = getAuth(app);

    startFirestore();

    // Initialize Storage
    storage = getStorage(app);

    // Same region as the functions (functions/src/index.ts)
    functions = getFunctions(app, 'europe-west3');

    // Connect to the local emulators in development (npm run emulators)
    if (useEmulator) {
      connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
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
 * Logout on a shared phone: deletes Firestore's IndexedDB cache, which still
 * holds the last team's documents (its join code too), and starts a fresh
 * Firestore, so the next team can join without a reload.
 */
export const clearFirestoreCache = async (): Promise<void> => {
  const old = db;
  await terminate(old);
  try {
    await clearIndexedDbPersistence(old);
  } catch (error) {
    // Another open tab of the app still uses the cache
    console.warn('[firebase] Could not clear the Firestore cache', error);
  }
  startFirestore();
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
