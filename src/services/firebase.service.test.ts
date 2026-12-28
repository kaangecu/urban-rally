import { describe, expect, it, vi } from 'vitest';

// #167: logout empties Firestore's IndexedDB cache, so the next player on the
// phone can't read the last team's documents (and its join code) from storage
const firestore = vi.hoisted(() => ({
  instances: [] as { id: number }[],
  terminate: vi.fn(async () => {}),
  clearIndexedDbPersistence: vi.fn(async () => {}),
}));

vi.mock('firebase/app', () => ({ initializeApp: vi.fn(() => ({})) }));
vi.mock('firebase/auth', () => ({ getAuth: vi.fn(() => ({})), signInAnonymously: vi.fn(), connectAuthEmulator: vi.fn() }));
vi.mock('firebase/storage', () => ({ getStorage: vi.fn(() => ({})), connectStorageEmulator: vi.fn() }));
vi.mock('firebase/functions', () => ({ getFunctions: vi.fn(() => ({})), connectFunctionsEmulator: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  initializeFirestore: vi.fn(() => {
    const instance = { id: firestore.instances.length };
    firestore.instances.push(instance);
    return instance;
  }),
  persistentLocalCache: vi.fn(() => ({})),
  persistentMultipleTabManager: vi.fn(() => ({})),
  connectFirestoreEmulator: vi.fn(),
  terminate: firestore.terminate,
  clearIndexedDbPersistence: firestore.clearIndexedDbPersistence,
}));

const { clearFirestoreCache, getFirebaseFirestore, initializeFirebase } = await import('./firebase.service');

describe('clearFirestoreCache', () => {
  it('stops Firestore, deletes its cache and gives the app a fresh instance', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await initializeFirebase();
    const old = getFirebaseFirestore();

    await clearFirestoreCache();

    expect(firestore.terminate).toHaveBeenCalledWith(old);
    expect(firestore.clearIndexedDbPersistence).toHaveBeenCalledWith(old);
    expect(firestore.terminate.mock.invocationCallOrder[0]).toBeLessThan(
      firestore.clearIndexedDbPersistence.mock.invocationCallOrder[0],
    );
    expect(getFirebaseFirestore()).not.toBe(old);
  });

  it('still gives the app a working instance when another tab keeps the cache open', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const old = getFirebaseFirestore();
    firestore.clearIndexedDbPersistence.mockRejectedValueOnce(Object.assign(new Error('open'), { code: 'failed-precondition' }));

    await clearFirestoreCache();

    expect(getFirebaseFirestore()).not.toBe(old);
  });
});
