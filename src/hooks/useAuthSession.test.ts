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
  clearFirestoreCache: vi.fn(),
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
  clearFirestoreCache: auth.clearFirestoreCache,
}));

const { useAuthSession } = await import('./useAuthSession');
const { useAuthStore } = await import('../store/authStore');
const { useTaskStore } = await import('../store/taskStore');
const { useEventStore } = await import('../store/eventStore');
const { useMapStore } = await import('../store/mapStore');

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
    auth.clearFirestoreCache.mockReset().mockResolvedValue(undefined);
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

  it('drops a stored team when the token has no teamId claim', async () => {
    useAuthStore.setState({ team });
    const { result } = renderHook(() => useAuthSession());

    emitAuth({ uid: 'u1' });

    await vi.waitFor(() => expect(result.current.status).toBe('join'));
    expect(useAuthStore.getState().team).toBeNull();
    expect(auth.loadTeam).not.toHaveBeenCalled();
  });

  // #163: a team read that lands after logout must not bring the team back
  it('ignores a team read from the claim that lands after logout', async () => {
    auth.claims = { teamId: 'team-1' };
    let land!: (value: unknown) => void;
    auth.loadTeam.mockReturnValue(new Promise((resolve) => (land = resolve)));
    auth.signOut.mockImplementation(async () => auth.listener?.(null));
    const { result } = renderHook(() => useAuthSession());
    emitAuth({ uid: 'u1' });
    await vi.waitFor(() => expect(auth.loadTeam).toHaveBeenCalled());

    await act(() => result.current.logout());
    await act(async () => land({ team, tenant: { id: 'org' } }));

    expect(useAuthStore.getState().team).toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(localStorage.getItem('urban-rally-auth') ?? '').not.toContain('team-1');
    expect(result.current.status).toBe('join');
  });

  // #171 item 2: two quick sign-ins, the first one's read lands last
  it("keeps the second sign-in's team when the first sign-in's read lands last", async () => {
    let landFirst!: (value: unknown) => void;
    auth.loadTeam.mockImplementation((id: string) =>
      id === 'team-a'
        ? new Promise((resolve) => (landFirst = resolve))
        : Promise.resolve({ team: { ...team, id: 'team-b' }, tenant: { id: 'org' } }),
    );
    renderHook(() => useAuthSession());

    auth.claims = { teamId: 'team-a' };
    emitAuth({ uid: 'u1' });
    await vi.waitFor(() => expect(auth.loadTeam).toHaveBeenCalledWith('team-a'));
    auth.claims = { teamId: 'team-b' };
    emitAuth({ uid: 'u2' });
    await vi.waitFor(() => expect(useAuthStore.getState().team?.id).toBe('team-b'));

    await act(async () => landFirst({ team: { ...team, id: 'team-a' }, tenant: { id: 'org' } }));

    expect(useAuthStore.getState().team?.id).toBe('team-b');
  });

  // #171 item 2: the old team's tasks, event and map must not show under the new team
  it('starts the task, event and map stores clean when the claim names another team', async () => {
    useAuthStore.setState({ team: { ...team, id: 'old-team' } });
    useTaskStore.setState({ tasks: [{ id: 'old-task' } as never], tasksEventId: 'old-event' });
    useEventStore.setState({ event: { id: 'old-event' } as never });
    useMapStore.setState({ center: [48, 11] });
    auth.claims = { teamId: 'team-1' };
    auth.loadTeam.mockResolvedValue({ team, tenant: { id: 'org' } });
    renderHook(() => useAuthSession());

    emitAuth({ uid: 'u1' });

    await vi.waitFor(() => expect(useAuthStore.getState().team?.id).toBe('team-1'));
    expect(useTaskStore.getState().tasks).toEqual([]);
    expect(useEventStore.getState().event).toBeNull();
    expect(useMapStore.getState().center).toBeNull();
  });

  // #167: the next player must not find this team's documents in the cache
  it('empties the Firestore cache after signing out', async () => {
    const { result } = renderHook(() => useAuthSession());

    await act(() => result.current.logout());

    expect(auth.clearFirestoreCache).toHaveBeenCalledOnce();
    expect(auth.signOut.mock.invocationCallOrder[0]).toBeLessThan(auth.clearFirestoreCache.mock.invocationCallOrder[0]);
  });

  it('still logs out when the cache cannot be emptied', async () => {
    auth.clearFirestoreCache.mockRejectedValue(new Error('blocked'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useAuthSession());

    await act(() => result.current.logout());

    expect(useAuthStore.getState().team).toBeNull();
  });
});
