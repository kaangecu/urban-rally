import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Team } from '../../shared/schema';

type AuthListener = (user: { uid: string } | null) => void;

const auth = vi.hoisted(() => ({
  listener: null as ((user: { uid: string } | null) => void) | null,
  signOut: vi.fn(),
  claims: {} as Record<string, unknown>,
  loadTeam: vi.fn(),
  leaveTeam: vi.fn(),
  currentUser: null as { isAnonymous: boolean } | null,
}));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, listener: AuthListener) => {
    auth.listener = listener;
    return () => {
      auth.listener = null;
    };
  },
  signOut: auth.signOut,
  getIdTokenResult: async () => ({ claims: auth.claims }),
}));

vi.mock('../services/team.service', () => ({ loadTeam: auth.loadTeam, leaveTeam: auth.leaveTeam }));

vi.mock('../services/firebase.service', () => ({
  getFirebaseAuth: () => ({ currentUser: auth.currentUser }),
}));

const { useAuthSession } = await import('./useAuthSession');
const { useAuthStore } = await import('../store/authStore');

const team = { id: 'team-1', accessCode: 'ABCD2345' } as Team;

function emitAuth(user: { uid: string } | null) {
  act(() => auth.listener?.(user));
}

describe('useAuthSession', () => {
  beforeEach(() => {
    localStorage.clear();
    useAuthStore.setState({ team: null, tenant: null });
    auth.signOut.mockReset().mockResolvedValue(undefined);
    auth.claims = {};
    auth.loadTeam.mockReset();
    auth.leaveTeam.mockReset().mockResolvedValue(undefined);
    auth.currentUser = null;
  });

  it('gives the seat back before an anonymous player logs out', async () => {
    auth.currentUser = { isAnonymous: true };
    const { result } = renderHook(() => useAuthSession());

    await act(() => result.current.logout());

    expect(auth.leaveTeam).toHaveBeenCalledOnce();
    expect(auth.signOut).toHaveBeenCalledOnce();
  });

  it('keeps the seat when a player with an email logs out', async () => {
    auth.currentUser = { isAnonymous: false };
    const { result } = renderHook(() => useAuthSession());

    await act(() => result.current.logout());

    expect(auth.leaveTeam).not.toHaveBeenCalled();
    expect(auth.signOut).toHaveBeenCalledOnce();
  });

  it('still logs out when leaveTeam fails', async () => {
    auth.currentUser = { isAnonymous: true };
    auth.leaveTeam.mockRejectedValue(new Error('offline'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useAuthSession());

    await act(() => result.current.logout());

    expect(auth.signOut).toHaveBeenCalledOnce();
  });

  it('is loading until Firebase reports the auth state', () => {
    const { result } = renderHook(() => useAuthSession());
    expect(result.current.status).toBe('loading');
  });

  it('shows join when signed out, even with a team left in the store', () => {
    useAuthStore.setState({ team });
    const { result } = renderHook(() => useAuthSession());

    emitAuth(null);

    expect(result.current.status).toBe('join');
    expect(useAuthStore.getState().team).toBeNull();
  });

  it('shows join when signed in without a team', () => {
    const { result } = renderHook(() => useAuthSession());

    emitAuth({ uid: 'u1' });

    expect(result.current.status).toBe('join');
  });

  it('shows the game when signed in with a team', () => {
    useAuthStore.setState({ team });
    const { result } = renderHook(() => useAuthSession());

    emitAuth({ uid: 'u1' });

    expect(result.current.status).toBe('game');
  });

  it('logout clears the store and localStorage and signs out of Firebase', async () => {
    useAuthStore.getState().setTeam(team);
    const { result } = renderHook(() => useAuthSession());
    emitAuth({ uid: 'u1' });

    await act(() => result.current.logout());

    expect(auth.signOut).toHaveBeenCalledOnce();
    expect(useAuthStore.getState().team).toBeNull();
    expect(localStorage.getItem('urban-rally-auth') ?? '').not.toContain('team-1');
  });

  it('does not persist a login flag', () => {
    useAuthStore.getState().setTeam(team);
    expect(localStorage.getItem('urban-rally-auth')).not.toContain('isAuthenticated');
  });

  it('loads the team from the teamId claim when the store is empty', async () => {
    auth.claims = { teamId: 'team-1', tenantId: 'org' };
    auth.loadTeam.mockResolvedValue({ team, tenant: { id: 'org' } });
    const { result } = renderHook(() => useAuthSession());

    emitAuth({ uid: 'u1' });

    await vi.waitFor(() => expect(result.current.status).toBe('game'));
    expect(auth.loadTeam).toHaveBeenCalledWith('team-1');
    expect(useAuthStore.getState().team).toEqual(team);
  });

  it('replaces a stored team that is not the one in the claim', async () => {
    useAuthStore.setState({ team: { ...team, id: 'old-team' } });
    auth.claims = { teamId: 'team-1', tenantId: 'org' };
    auth.loadTeam.mockResolvedValue({ team, tenant: { id: 'org' } });
    renderHook(() => useAuthSession());

    emitAuth({ uid: 'u1' });

    await vi.waitFor(() => expect(useAuthStore.getState().team?.id).toBe('team-1'));
  });

  it('recheckTeam follows a move to another team in the refreshed token', async () => {
    useAuthStore.setState({ team });
    auth.claims = { teamId: 'team-1' };
    const { result } = renderHook(() => useAuthSession());
    emitAuth({ uid: 'u1' });
    const moved = { id: 'team-2', accessCode: 'EFGH2345' } as Team;
    auth.claims = { teamId: 'team-2' };
    auth.loadTeam.mockResolvedValue({ team: moved, tenant: { id: 'org' } });

    await act(() => result.current.recheckTeam());

    expect(useAuthStore.getState().team?.id).toBe('team-2');
  });

  it('recheckTeam goes back to join when the token has no team any more', async () => {
    useAuthStore.setState({ team });
    auth.claims = { teamId: 'team-1' };
    const { result } = renderHook(() => useAuthSession());
    emitAuth({ uid: 'u1' });
    auth.claims = {};

    await act(() => result.current.recheckTeam());

    expect(result.current.status).toBe('join');
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('drops a stored team when the token has no teamId claim', async () => {
    useAuthStore.setState({ team });
    const { result } = renderHook(() => useAuthSession());

    emitAuth({ uid: 'u1' });

    await vi.waitFor(() => expect(result.current.status).toBe('join'));
    expect(useAuthStore.getState().team).toBeNull();
    expect(auth.loadTeam).not.toHaveBeenCalled();
  });
});
