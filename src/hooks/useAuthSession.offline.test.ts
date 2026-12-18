import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Team } from '../../shared/schema';

// A phone that is offline when its ID token needs a refresh (review of #110)
const auth = vi.hoisted(() => ({ listener: null as ((user: { uid: string } | null) => void) | null }));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, listener: (user: { uid: string } | null) => void) => {
    auth.listener = listener;
    return () => {};
  },
  signOut: vi.fn(),
  getIdTokenResult: vi.fn().mockRejectedValue(Object.assign(new Error('offline'), { code: 'auth/network-request-failed' })),
}));
vi.mock('../services/team.service', () => ({ loadTeam: vi.fn(), leaveTeam: vi.fn() }));
vi.mock('../services/firebase.service', () => ({ getFirebaseAuth: () => ({ currentUser: null }) }));

const { useAuthSession } = await import('./useAuthSession');
const { useAuthStore } = await import('../store/authStore');

describe('useAuthSession offline', () => {
  it('keeps playing with the stored team when the token cannot be read', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    useAuthStore.setState({ team: { id: 'team-1' } as Team, tenant: null });
    const { result } = renderHook(() => useAuthSession());

    await act(async () => auth.listener?.({ uid: 'u1' }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(result.current.status).toBe('game');
    expect(useAuthStore.getState().team?.id).toBe('team-1');
    expect(unhandled).not.toHaveBeenCalled();
    process.off('unhandledRejection', unhandled);
  });
});
