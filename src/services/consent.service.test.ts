import { beforeEach, describe, expect, it, vi } from 'vitest';

// Review of #124: an offline load must not count as a missing member record
const snap = vi.hoisted(() => ({
  next: null as ((snapshot: unknown) => void) | null,
  error: null as ((error: unknown) => void) | null,
}));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({})),
  onSnapshot: (_ref: unknown, next: (snapshot: unknown) => void, error: (error: unknown) => void) => {
    snap.next = next;
    snap.error = error;
    return () => {};
  },
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('./firebase.service', () => ({ getFirebaseFirestore: vi.fn(() => ({})), getFirebaseFunctions: vi.fn() }));

const { watchConsentVersion } = await import('./consent.service');

const snapshot = (exists: boolean, fromCache: boolean) => ({
  exists: () => exists,
  get: () => '2026-10',
  metadata: { fromCache },
});

describe('watchConsentVersion', () => {
  beforeEach(() => {
    snap.next = null;
    snap.error = null;
  });

  it('a record missing only from the offline cache is not reported missing', () => {
    const onMissing = vi.fn();
    watchConsentVersion('team-1', 'u1', vi.fn(), onMissing);
    snap.next?.(snapshot(false, true));
    expect(onMissing).not.toHaveBeenCalled();
  });

  it('a record the server says is gone is reported missing', () => {
    const onMissing = vi.fn();
    watchConsentVersion('team-1', 'u1', vi.fn(), onMissing);
    snap.next?.(snapshot(false, false));
    expect(onMissing).toHaveBeenCalledOnce();
  });

  it('only permission-denied counts as missing, not a network error', () => {
    const onMissing = vi.fn();
    watchConsentVersion('team-1', 'u1', vi.fn(), onMissing);
    snap.error?.({ code: 'unavailable' });
    expect(onMissing).not.toHaveBeenCalled();
    snap.error?.({ code: 'permission-denied' });
    expect(onMissing).toHaveBeenCalledOnce();
  });
});
