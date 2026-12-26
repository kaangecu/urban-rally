import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Team } from '../../shared/schema';

// Review of #124: recheckTeam after the member record went missing
const auth = vi.hoisted(() => ({
  listener: null as ((user: { uid: string } | null) => void) | null,
  getIdTokenResult: vi.fn(),
}));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, listener: (user: { uid: string } | null) => void) => {
    auth.listener = listener;
    return () => {};
  },
  signOut: vi.fn(),
  getIdTokenResult: auth.getIdTokenResult,
}));
const team = vi.hoisted(() => ({ loadTeam: vi.fn() }));
vi.mock('../services/team.service', () => ({ loadTeam: team.loadTeam, leaveTeam: vi.fn() }));
vi.mock('../services/firebase.service', () => ({ getFirebaseAuth: () => ({ currentUser: null }) }));

const { useAuthSession } = await import('./useAuthSession');
const { useAuthStore } = await import('../store/authStore');

async function signedInOnTeam1() {
  useAuthStore.setState({ team: { id: 'team-1' } as Team, tenant: null });
  auth.getIdTokenResult.mockResolvedValue({ claims: { teamId: 'team-1' } });
  const hook = renderHook(() => useAuthSession());
  await act(async () => auth.listener?.({ uid: 'u1' }));
  return hook;
}

describe('useAuthSession recheckTeam', () => {
  beforeEach(() => {
    auth.getIdTokenResult.mockReset();
    team.loadTeam.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the team when the token cannot be refreshed offline', async () => {
    const { result } = await signedInOnTeam1();
    auth.getIdTokenResult.mockRejectedValue(Object.assign(new Error('offline'), { code: 'auth/network-request-failed' }));

    await act(() => result.current.recheckTeam());

    expect(useAuthStore.getState().team?.id).toBe('team-1');
    expect(result.current.status).toBe('game');
  });

  it('follows an organiser move whose new claim arrives after the member record is gone', async () => {
    const { result } = await signedInOnTeam1();
    vi.useFakeTimers();
    team.loadTeam.mockResolvedValue({ team: { id: 'team-2' }, tenant: null });
    // The first refresh still says team-1; the server sets team-2 a moment later
    auth.getIdTokenResult
      .mockResolvedValueOnce({ claims: { teamId: 'team-1' } })
      .mockResolvedValue({ claims: { teamId: 'team-2' } });

    let done: Promise<void> = Promise.resolve();
    act(() => {
      done = result.current.recheckTeam();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
      await done;
    });

    expect(useAuthStore.getState().team?.id).toBe('team-2');
  });
});
