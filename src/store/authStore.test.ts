import { describe, expect, it } from 'vitest';
import { useAuthStore } from './authStore';

describe('authStore.setLoading', () => {
  it('keeps an error that was set while loading when the load finishes', () => {
    useAuthStore.getState().setLoading(true);
    useAuthStore.getState().setError('That code does not match a team.');
    useAuthStore.getState().setLoading(false);
    expect(useAuthStore.getState().error).toBe('That code does not match a team.');
  });

  it('clears the last error when a new load starts', () => {
    useAuthStore.getState().setError('old');
    useAuthStore.getState().setLoading(true);
    expect(useAuthStore.getState().error).toBeNull();
  });
});

// #163: a submit result or team snapshot that lands after logout
describe('authStore.updateTeam', () => {
  const team = { id: 'team-1', score: 10, completedTaskIds: [] } as never;

  it('brings newer data for the team in the store', () => {
    useAuthStore.setState({ team, isAuthenticated: true });
    useAuthStore.getState().updateTeam({ id: 'team-1', score: 30, completedTaskIds: ['a'] } as never);
    expect(useAuthStore.getState().team?.score).toBe(30);
  });

  it('does not bring a team back after logout', () => {
    useAuthStore.setState({ team, isAuthenticated: true });
    useAuthStore.getState().logout();
    useAuthStore.getState().updateTeam({ id: 'team-1', score: 30, completedTaskIds: ['a'] } as never);
    expect(useAuthStore.getState().team).toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(localStorage.getItem('urban-rally-auth') ?? '').not.toContain('team-1');
  });

  it("does not replace another team's data", () => {
    useAuthStore.setState({ team: { id: 'team-2', score: 0, completedTaskIds: [] } as never, isAuthenticated: true });
    useAuthStore.getState().updateTeam({ id: 'team-1', score: 30, completedTaskIds: ['a'] } as never);
    expect(useAuthStore.getState().team?.id).toBe('team-2');
  });
});
