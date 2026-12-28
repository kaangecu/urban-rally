import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '../store/authStore';
import { useTeamSync } from './useTeamSync';

const firestore = vi.hoisted(() => ({ onNext: null as null | ((snapshot: unknown) => void) }));

vi.mock('../services/firebase.service', () => ({ getFirebaseFirestore: () => ({}) }));
vi.mock('../services/event.service', () => ({ getEventById: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  onSnapshot: (_ref: unknown, onNext: (snapshot: unknown) => void) => {
    firestore.onNext = onNext;
    return () => {};
  },
}));

const snapshot = (score: number) => ({
  id: 'team-1',
  exists: () => true,
  data: () => ({ eventId: 'e', tenantId: 'x', accessCode: 'ABCD2345', score, completedTaskIds: [] }),
});

describe('useTeamSync', () => {
  // #163
  it('does not bring the team back when a snapshot lands after logout', () => {
    useAuthStore.setState({ team: { id: 'team-1', score: 0, completedTaskIds: [] } as never, isAuthenticated: true });
    renderHook(() => useTeamSync());
    const late = firestore.onNext!;

    act(() => useAuthStore.getState().logout());
    act(() => late(snapshot(50)));

    expect(useAuthStore.getState().team).toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });
});
