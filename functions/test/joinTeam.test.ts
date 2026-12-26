import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT_ID, callFunction, signInAnonymously } from './emulator';

interface JoinResult {
  teamId: string;
  tenantId: string;
  eventId: string;
}

let app: App;
let db: Firestore;

const now = new Date();
const later = new Date(now.getTime() + 24 * 60 * 60 * 1000);
const join = (code: string, idToken?: string, extra: Record<string, unknown> = {}) =>
  callFunction<JoinResult>('joinTeam', { code, displayName: 'Ada', consentVersion: '2026-10', ...extra }, idToken);

async function seedTeam(id: string, code: string, overrides: Record<string, unknown> = {}) {
  await db.doc(`teams/${id}`).set({
    tenantId: 'join-org',
    eventId: 'join-event',
    accessCode: code,
    teamName: id,
    memberCount: 0,
    score: 0,
    completedTaskIds: [],
    isActive: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  });
}

beforeAll(async () => {
  app = initializeApp({ projectId: PROJECT_ID }, 'joinTeam-test');
  db = getFirestore(app);
  const stamps = { tenantId: 'join-org', createdAt: now, updatedAt: now };
  await db.doc('tenants/join-org').set({ ...stamps, name: 'Join Org', slug: 'join-org', primaryColor: '#000000', isActive: true });
  await db.doc('events/join-event').set({
    ...stamps, name: 'Join Event', startDate: now, endDate: later, isActive: true, maxTeamSize: 2,
    mapCenter: { lat: 52.52, lng: 13.405 }, mapZoom: 13,
  });
  await db.doc('events/ended-event').set({
    ...stamps, name: 'Ended Event', startDate: now, endDate: later, isActive: false,
    mapCenter: { lat: 52.52, lng: 13.405 }, mapZoom: 13,
  });
  await seedTeam('team-open', 'OPENAAAA');
  await seedTeam('team-other', 'OTHERBBB');
  await seedTeam('team-repeat', 'REPEATCC');
  await seedTeam('team-claims', 'CLAIMSDD');
  await seedTeam('team-full', 'FULLEEEE', { memberCount: 2 });
  await seedTeam('team-ended', 'ENDEDFFF', { eventId: 'ended-event' });
  await seedTeam('team-locked', 'LOCKEDGG');
});

afterAll(async () => {
  await deleteApp(app);
});

describe('joinTeam', () => {
  it('rejects a signed-out caller', async () => {
    const response = await join('OPENAAAA');
    expect(response.body.error?.status).toBe('UNAUTHENTICATED');
  });

  it('rejects a missing display name', async () => {
    const { idToken } = await signInAnonymously();
    const response = await join('OPENAAAA', idToken, { displayName: '  ' });
    expect(response.body.error?.status).toBe('INVALID_ARGUMENT');
  });

  it('rejects a wrong code', async () => {
    const { idToken } = await signInAnonymously();
    const response = await join('NOSUCHHH', idToken);
    expect(response.body.error?.status).toBe('NOT_FOUND');
  });

  it('rejects a team whose event is not active', async () => {
    const { idToken } = await signInAnonymously();
    const response = await join('ENDEDFFF', idToken);
    expect(response.body.error?.status).toBe('FAILED_PRECONDITION');
    expect(response.body.error).toMatchObject({ details: { reason: 'event-inactive' } });
  });

  it('rejects a full team', async () => {
    const { idToken } = await signInAnonymously();
    const response = await join('FULLEEEE', idToken);
    expect(response.body.error?.status).toBe('FAILED_PRECONDITION');
    expect(response.body.error).toMatchObject({ details: { reason: 'team-full' } });
  });

  it('accepts lower-case codes with spaces around them', async () => {
    const { idToken } = await signInAnonymously();
    const response = await join('  openaaaa ', idToken);
    expect(response.body.result?.teamId).toBe('team-open');
  });

  it('adds the member and sets claims from the server, never from the caller', async () => {
    const { idToken, uid } = await signInAnonymously();

    const response = await join('CLAIMSDD', idToken, { tenantId: 'evil-org', staffRole: 'owner', teamId: 'team-other' });

    expect(response.body.result).toEqual({ teamId: 'team-claims', tenantId: 'join-org', eventId: 'join-event' });
    const user = await getAuth(app).getUser(uid);
    expect(user.customClaims).toEqual({ teamId: 'team-claims', tenantId: 'join-org', eventId: 'join-event' });
    const member = (await db.doc(`teams/team-claims/members/${uid}`).get()).data();
    expect(member).toMatchObject({ teamId: 'team-claims', tenantId: 'join-org', displayName: 'Ada', consentVersion: '2026-10' });
    expect(member?.consentAt).toBeDefined();
    expect(member).not.toHaveProperty('staffRole');
  });

  it('keeps staff claims the account already has', async () => {
    await seedTeam('team-staff', 'STAFFHHH');
    const { idToken, uid } = await signInAnonymously();
    await getAuth(app).setCustomUserClaims(uid, { staffTenantId: 'join-org', staffRole: 'owner' });

    await join('STAFFHHH', idToken);

    const user = await getAuth(app).getUser(uid);
    expect(user.customClaims).toEqual({
      staffTenantId: 'join-org', staffRole: 'owner', teamId: 'team-staff', tenantId: 'join-org', eventId: 'join-event',
    });
  });

  it('treats the same join twice as a no-op', async () => {
    const { idToken, uid } = await signInAnonymously();

    const first = await join('REPEATCC', idToken);
    const joinedAt = (await db.doc(`teams/team-repeat/members/${uid}`).get()).get('joinedAt');
    const second = await join('REPEATCC', idToken, { displayName: 'Someone else' });

    expect(second.body.result).toEqual(first.body.result);
    const team = (await db.doc('teams/team-repeat').get()).data();
    expect(team?.memberCount).toBe(1);
    const member = (await db.doc(`teams/team-repeat/members/${uid}`).get()).data();
    expect(member?.displayName).toBe('Ada');
    expect(member?.joinedAt).toEqual(joinedAt);
  });

  it('refuses a join to a second team', async () => {
    const { idToken, uid } = await signInAnonymously();
    await join('OPENAAAA', idToken);

    const response = await join('OTHERBBB', idToken);

    expect(response.body.error?.status).toBe('FAILED_PRECONDITION');
    expect(response.body.error).toMatchObject({ details: { reason: 'already-on-team' } });
    expect((await db.doc(`teams/team-other/members/${uid}`).get()).exists).toBe(false);
  });

  it('blocks the 6th wrong code in 10 minutes, and the right code too', async () => {
    const { idToken } = await signInAnonymously();
    for (let attempt = 1; attempt <= 5; attempt++) {
      const response = await join(`WRONG00${attempt}`, idToken);
      expect(response.body.error?.status).toBe('NOT_FOUND');
    }

    const sixth = await join('WRONG006', idToken);
    const right = await join('LOCKEDGG', idToken);

    expect(sixth.body.error?.status).toBe('RESOURCE_EXHAUSTED');
    expect(right.body.error?.status).toBe('RESOURCE_EXHAUSTED');
  });

  it('counts parallel wrong codes one by one', async () => {
    const { idToken } = await signInAnonymously();

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, attempt) => join(`PARALLEL${attempt}`, idToken)),
    );

    const statuses = responses.map((response) => response.body.error?.status);
    expect(statuses.filter((status) => status === 'NOT_FOUND')).toHaveLength(5);
    expect(statuses.filter((status) => status === 'RESOURCE_EXHAUSTED')).toHaveLength(5);
  });

  it('lets parallel joins to two teams add the player to only one', async () => {
    await seedTeam('team-race-a', 'RACEAAAA');
    await seedTeam('team-race-b', 'RACEBBBB');
    const { idToken, uid } = await signInAnonymously();

    await Promise.all([join('RACEAAAA', idToken), join('RACEBBBB', idToken)]);

    const memberships = await Promise.all(
      ['team-race-a', 'team-race-b'].map((id) => db.doc(`teams/${id}/members/${uid}`).get()),
    );
    expect(memberships.filter((snap) => snap.exists)).toHaveLength(1);
  });

  it('lets a player from an earlier event join a team at a new event', async () => {
    const stamps = { tenantId: 'join-org', createdAt: now, updatedAt: now };
    await db.doc('events/join-past').set({ ...stamps, name: 'Past', startDate: now, endDate: now, isActive: false, mapCenter: { lat: 52.52, lng: 13.405 }, mapZoom: 13 });
    await seedTeam('team-past', 'PASTHHHH', { eventId: 'join-past' });
    await seedTeam('team-next', 'NEXTJJJJ');
    const { idToken, uid } = await signInAnonymously();
    await getAuth(app).setCustomUserClaims(uid, { teamId: 'team-past', tenantId: 'join-org' });
    await db.doc(`joinAttempts/${uid}`).set({ teamId: 'team-past' });

    const response = await join('NEXTJJJJ', idToken);

    expect(response.body.result).toMatchObject({ teamId: 'team-next', eventId: 'join-event' });
    expect((await db.doc(`joinAttempts/${uid}`).get()).get('teamId')).toBe('team-next');
    expect((await getAuth(app).getUser(uid)).customClaims).toMatchObject({ teamId: 'team-next' });
  });

  it('keeps the one-team record when a joined player types a wrong code', async () => {
    await seedTeam('team-typo', 'TYPOLLLL');
    const { idToken, uid } = await signInAnonymously();
    await join('TYPOLLLL', idToken);
    await join('WRONGKKK', idToken);
    expect((await db.doc(`joinAttempts/${uid}`).get()).get('teamId')).toBe('team-typo');
  });

  it('keeps the joined team on the attempts record after a wrong code', async () => {
    const { idToken, uid } = await signInAnonymously();
    await seedTeam('team-keep', 'KEEPHHHH');
    await join('KEEPHHHH', idToken);

    await join('NOPENOPE', idToken);

    expect((await db.doc(`joinAttempts/${uid}`).get()).get('teamId')).toBe('team-keep');
  });

  it('refuses consent to an outdated version of the terms', async () => {
    const { idToken } = await signInAnonymously();
    await seedTeam('team-consent', 'CONSENTJ');
    const response = await join('CONSENTJ', idToken, { consentVersion: '2025-01' });
    expect(response.body.error?.status).toBe('INVALID_ARGUMENT');
  });

  it('one team per event holds across events: on A1, then B1, A2 is refused', async () => {
    const stamps = { tenantId: 'join-org', createdAt: now, updatedAt: now };
    await db.doc('events/join-event-b').set({ ...stamps, name: 'Second', startDate: now, endDate: later, isActive: true, maxTeamSize: 4, mapCenter: { lat: 52.52, lng: 13.405 }, mapZoom: 13 });
    await seedTeam('team-a1', 'AONEMMMM');
    await seedTeam('team-b1', 'BONENNNN', { eventId: 'join-event-b' });
    await seedTeam('team-a2', 'ATWOPPPP');
    const { idToken, uid } = await signInAnonymously();
    expect((await join('AONEMMMM', idToken)).body.result?.teamId).toBe('team-a1');
    expect((await join('BONENNNN', idToken)).body.result?.teamId).toBe('team-b1');

    const response = await join('ATWOPPPP', idToken);

    expect(response.body.error).toMatchObject({ details: { reason: 'already-on-team' } });
    expect((await db.doc(`teams/team-a2/members/${uid}`).get()).exists).toBe(false);
  });

  it('a player on a new team cannot switch back to their team at an ended event', async () => {
    await seedTeam('team-back-old', 'BACKOLDQ', { eventId: 'ended-event' });
    await seedTeam('team-back-new', 'BACKNEWR');
    const { idToken, uid } = await signInAnonymously();
    await db.doc(`teams/team-back-old/members/${uid}`).set({ id: uid, tenantId: 'join-org', teamId: 'team-back-old', displayName: 'Ada', joinedAt: now });
    await getAuth(app).setCustomUserClaims(uid, { teamId: 'team-back-old', tenantId: 'join-org', eventId: 'ended-event' });
    expect((await join('BACKNEWR', idToken)).body.result?.teamId).toBe('team-back-new');

    const response = await join('BACKOLDQ', idToken);

    expect(response.body.error?.status).toBe('FAILED_PRECONDITION');
    expect((await getAuth(app).getUser(uid)).customClaims).toMatchObject({ teamId: 'team-back-new' });
    expect((await db.doc(`joinAttempts/${uid}`).get()).get('teamId')).toBe('team-back-new');
  });
});
