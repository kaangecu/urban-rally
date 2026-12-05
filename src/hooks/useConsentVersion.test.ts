import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const watch = vi.hoisted(() => ({
  onVersion: null as ((version: string | undefined) => void) | null,
  onMissing: null as (() => void) | null,
}));

vi.mock('../services/consent.service', () => ({
  watchConsentVersion: (_team: string, _uid: string, onVersion: (version: string | undefined) => void, onMissing: () => void) => {
    watch.onVersion = onVersion;
    watch.onMissing = onMissing;
    return () => {};
  },
}));
vi.mock('../services/firebase.service', () => ({ getFirebaseAuth: () => ({ currentUser: { uid: 'u1' } }) }));

const { useConsentVersion } = await import('./useConsentVersion');

describe('useConsentVersion', () => {
  beforeEach(() => {
    watch.onVersion = null;
    watch.onMissing = null;
  });

  it('a missing member record (moved or deleted) calls onMissing and asks for no consent', () => {
    const onMissing = vi.fn();
    const { result, rerender } = renderHook(() => useConsentVersion('team-1', onMissing));
    watch.onMissing?.();
    rerender();
    expect(onMissing).toHaveBeenCalledOnce();
    expect(result.current).toBeNull();
  });
});
