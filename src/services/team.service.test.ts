import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  callable: vi.fn(),
  signInAnonymously: vi.fn(),
  getIdToken: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  currentUser: null as null | { uid: string },
}));

vi.mock('firebase/functions', () => ({ httpsCallable: () => sdk.callable }));
vi.mock('firebase/auth', () => ({
  signInAnonymously: sdk.signInAnonymously,
  getIdToken: sdk.getIdToken,
}));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  getDoc: sdk.getDoc,
  setDoc: sdk.setDoc,
}));
vi.mock('./firebase.service', () => ({
  getFirebaseAuth: () => ({ currentUser: sdk.currentUser }),
  getFirebaseFirestore: () => ({}),
  getFirebaseFunctions: () => ({}),
}));

const { joinTeamWithCode } = await import('./team.service');

const snap = (id: string, data: Record<string, unknown>) => ({ id, exists: () => true, data: () => data });

describe('joinTeamWithCode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sdk.currentUser = null;
    sdk.signInAnonymously.mockImplementation(async () => {
      sdk.currentUser = { uid: 'uid-1' };
      return { user: sdk.currentUser };
    });
    sdk.callable.mockResolvedValue({ data: { teamId: 'team-1', tenantId: 'org', eventId: 'event-1' } });
    sdk.getDoc.mockImplementation(async (path: string) =>
      path === 'teams/team-1'
        ? snap('team-1', { tenantId: 'org', accessCode: 'ABCD2345', isActive: true })
        : snap('org', { name: 'Org', isActive: true }),
    );
  });

  const request = { code: 'ABCD2345', displayName: 'Ada', email: '', consentVersion: '2026-10' };

  it('signs in, calls joinTeam, refreshes the token, then reads the team', async () => {
    const { team, tenant } = await joinTeamWithCode(request);

    expect(sdk.signInAnonymously).toHaveBeenCalledOnce();
    expect(sdk.callable).toHaveBeenCalledWith({ code: 'ABCD2345', displayName: 'Ada', consentVersion: '2026-10' });
    expect(sdk.getIdToken).toHaveBeenCalledWith(sdk.currentUser, true);
    expect(sdk.getIdToken.mock.invocationCallOrder[0]).toBeLessThan(sdk.getDoc.mock.invocationCallOrder[0]);
    expect(team.id).toBe('team-1');
    expect(tenant.id).toBe('org');
  });

  it('keeps an existing sign-in', async () => {
    sdk.currentUser = { uid: 'uid-1' };
    await joinTeamWithCode(request);
    expect(sdk.signInAnonymously).not.toHaveBeenCalled();
  });

  it('saves an email on the own member document only when one is given', async () => {
    await joinTeamWithCode(request);
    expect(sdk.setDoc).not.toHaveBeenCalled();

    await joinTeamWithCode({ ...request, email: 'ada@example.com' });
    expect(sdk.setDoc).toHaveBeenCalledWith('teams/team-1/members/uid-1', { email: 'ada@example.com' }, { merge: true });
  });

  it('passes a function error through without reading the team', async () => {
    sdk.callable.mockRejectedValue(Object.assign(new Error('nope'), { code: 'functions/not-found' }));
    await expect(joinTeamWithCode(request)).rejects.toMatchObject({ code: 'functions/not-found' });
    expect(sdk.getDoc).not.toHaveBeenCalled();
  });
});
