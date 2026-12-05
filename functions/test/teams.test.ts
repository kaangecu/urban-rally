// F4 (#86): bulk team creation, code regeneration and moving a player.
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JOIN_CODE_ALPHABET } from '../../shared/joinCode';
import { PROJECT_ID, callFunction, signInAnonymously, signInWithClaims } from './emulator';

const TENANT = 'teams-org';
const now = new Date();
const stamps = { tenantId: TENANT, createdAt: now, updatedAt: now };
const codePattern = new RegExp(`^[${JOIN_CODE_ALPHABET}]{8}$`);

let app: App;
let db: Firestore;
let auth: Auth;
let organiser: string;
let otherStaff: string;
let player: string;

const call = <T>(name: string, data: unknown, idToken?: string) => callFunction<T>(name, data, idToken);

beforeAll(async () => {
  app = initializeApp({ projectId: PROJECT_ID }, 'teams-test');
  db = getFirestore(app);
  auth = getAuth(app);
  const event = { ...stamps, name: 'Event', isActive: true, maxTeamSize: 2, mapCenter: { lat: 52.5, lng: 13.4 }, mapZoom: 13, startDate: now, endDate: new Date(now.getTime() + 86_400_000) };
  await db.doc(`tenants/${TENANT}`).set({ ...stamps, name: 'Teams Org', slug: TENANT, primaryColor: '#000000', isActive: true });
  await db.doc('events/teams-event').set(event);
  await db.doc('events/teams-event-2').set(event);
  await db.doc('events/foreign-event').set({ ...event, tenantId: 'foreign-org' });
  organiser = (await signInWithClaims(auth, { staffTenantId: TENANT, staffRole: 'organiser' })).idToken;
  otherStaff = (await signInWithClaims(auth, { staffTenantId: 'foreign-org', staffRole: 'owner' })).idToken;
  player = (await signInWithClaims(auth, { teamId: 'x', tenantId: TENANT })).idToken;
});

afterAll(async () => {
  await deleteApp(app);
});

async function makeTeam(id: string, fields: Record<string, unknown> = {}) {
  await db.doc(`teams/${id}`).set({
    ...stamps, eventId: 'teams-event', accessCode: `${id}`.toUpperCase().slice(0, 8), teamName: id,
    memberCount: 0, score: 0, completedTaskIds: [], isActive: true, ...fields,
  });
}

/** A player who joined `teamId` the way joinTeam leaves things. */
async function joinedPlayer(teamId: string) {
  const { uid } = await signInAnonymously();
  await db.doc(`teams/${teamId}/members/${uid}`).set({ ...stamps, id: uid, teamId, displayName: 'Ada', consentVersion: '2026-10', consentAt: now, joinedAt: now });
  await db.doc(`teams/${teamId}`).update({ memberCount: (await db.doc(`teams/${teamId}`).get()).get('memberCount') + 1 });
  await db.doc(`joinAttempts/${uid}`).set({ teamId });
  await auth.setCustomUserClaims(uid, { teamId, tenantId: TENANT });
  return uid;
}

describe('createTeams', () => {
  it('creates one team per name with distinct random codes', async () => {
    const names = Array.from({ length: 40 }, (_, i) => `Team ${i + 1}`);
    const { body } = await call<{ teams: { id: string; teamName: string; accessCode: string }[] }>('createTeams', { eventId: 'teams-event', names }, organiser);
    const teams = body.result!.teams;
    expect(teams).toHaveLength(40);
    expect(new Set(teams.map((team) => team.accessCode)).size).toBe(40);
    for (const team of teams) expect(team.accessCode).toMatch(codePattern);

    const stored = (await db.doc(`teams/${teams[0].id}`).get()).data()!;
    expect(stored).toMatchObject({ tenantId: TENANT, eventId: 'teams-event', teamName: 'Team 1', memberCount: 0, score: 0, completedTaskIds: [], isActive: true });
  });

  it('refuses players, other tenants and signed-out callers', async () => {
    expect((await call('createTeams', { eventId: 'teams-event', names: ['A'] }, player)).body.error?.status).toBe('PERMISSION_DENIED');
    expect((await call('createTeams', { eventId: 'teams-event', names: ['A'] }, otherStaff)).body.error?.status).toBe('PERMISSION_DENIED');
    expect((await call('createTeams', { eventId: 'teams-event', names: ['A'] })).body.error?.status).toBe('UNAUTHENTICATED');
  });

  it('refuses an unknown event, empty names and more than 200 teams', async () => {
    expect((await call('createTeams', { eventId: 'nope', names: ['A'] }, organiser)).body.error?.status).toBe('NOT_FOUND');
    expect((await call('createTeams', { eventId: 'teams-event', names: [] }, organiser)).body.error?.status).toBe('INVALID_ARGUMENT');
    expect((await call('createTeams', { eventId: 'teams-event', names: [' '] }, organiser)).body.error?.status).toBe('INVALID_ARGUMENT');
    const tooMany = Array.from({ length: 201 }, (_, i) => `T${i}`);
    expect((await call('createTeams', { eventId: 'teams-event', names: tooMany }, organiser)).body.error?.status).toBe('INVALID_ARGUMENT');
  });
});

describe('regenerateTeamCode', () => {
  it('gives the team a new code, and the old one stops working', async () => {
    await makeTeam('regen-team', { accessCode: 'OLDCODE2' });
    const { body } = await call<{ accessCode: string }>('regenerateTeamCode', { teamId: 'regen-team' }, organiser);
    expect(body.result!.accessCode).toMatch(codePattern);
    expect(body.result!.accessCode).not.toBe('OLDCODE2');
    expect((await db.doc('teams/regen-team').get()).get('accessCode')).toBe(body.result!.accessCode);

    const { idToken } = await signInAnonymously();
    const join = await call('joinTeam', { code: 'OLDCODE2', displayName: 'Bo', consentVersion: '2026-10' }, idToken);
    expect(join.body.error?.status).toBe('NOT_FOUND');
  });

  it('refuses staff of another tenant and players', async () => {
    await makeTeam('regen-guarded', { accessCode: 'GUARDED2' });
    expect((await call('regenerateTeamCode', { teamId: 'regen-guarded' }, otherStaff)).body.error?.status).toBe('PERMISSION_DENIED');
    expect((await call('regenerateTeamCode', { teamId: 'regen-guarded' }, player)).body.error?.status).toBe('PERMISSION_DENIED');
    expect((await db.doc('teams/regen-guarded').get()).get('accessCode')).toBe('GUARDED2');
  });
});

describe('moveMember', () => {
  it('moves a player: member doc, counts, claims and the one-team record follow', async () => {
    await makeTeam('move-from');
    await makeTeam('move-to');
    const uid = await joinedPlayer('move-from');
    const { body } = await call('moveMember', { uid, fromTeamId: 'move-from', toTeamId: 'move-to' }, organiser);
    expect(body.error).toBeUndefined();

    expect((await db.doc(`teams/move-from/members/${uid}`).get()).exists).toBe(false);
    expect((await db.doc(`teams/move-to/members/${uid}`).get()).data()).toMatchObject({ teamId: 'move-to', displayName: 'Ada' });
    expect((await db.doc('teams/move-from').get()).get('memberCount')).toBe(0);
    expect((await db.doc('teams/move-to').get()).get('memberCount')).toBe(1);
    expect((await db.doc(`joinAttempts/${uid}`).get()).get('teamId')).toBe('move-to');
    expect((await auth.getUser(uid)).customClaims).toMatchObject({ teamId: 'move-to', tenantId: TENANT });
  });

  it('refuses a full team', async () => {
    await makeTeam('move-full');
    await makeTeam('move-src');
    await joinedPlayer('move-full');
    await joinedPlayer('move-full');
    const uid = await joinedPlayer('move-src');
    const { body } = await call('moveMember', { uid, fromTeamId: 'move-src', toTeamId: 'move-full' }, organiser);
    expect(body.error?.status).toBe('FAILED_PRECONDITION');
    expect((await db.doc(`teams/move-src/members/${uid}`).get()).exists).toBe(true);
  });

  it('refuses a move to another event', async () => {
    await makeTeam('move-a');
    await makeTeam('move-b', { eventId: 'teams-event-2' });
    const uid = await joinedPlayer('move-a');
    expect((await call('moveMember', { uid, fromTeamId: 'move-a', toTeamId: 'move-b' }, organiser)).body.error?.status).toBe('FAILED_PRECONDITION');
  });

  it('refuses a player who is not on the team, and other tenants', async () => {
    await makeTeam('move-c');
    await makeTeam('move-d');
    const { uid } = await signInAnonymously();
    expect((await call('moveMember', { uid, fromTeamId: 'move-c', toTeamId: 'move-d' }, organiser)).body.error?.status).toBe('NOT_FOUND');
    const member = await joinedPlayer('move-c');
    expect((await call('moveMember', { uid: member, fromTeamId: 'move-c', toTeamId: 'move-d' }, otherStaff)).body.error?.status).toBe('PERMISSION_DENIED');
    expect((await call('moveMember', { uid: member, fromTeamId: 'move-c', toTeamId: 'move-d' }, player)).body.error?.status).toBe('PERMISSION_DENIED');
  });

  it('a moved player cannot score for the old team with a token issued before the move', async () => {
    await makeTeam('stale-from');
    await makeTeam('stale-to');
    await db.doc('tasks/stale-gps').set({
      ...stamps, eventId: 'teams-event', title: 'GPS', description: 'GPS', type: 'GPS', points: 10,
      requiresPhoto: false, requiresVideo: false, requiresText: false, isActive: true,
    });
    const { uid, idToken } = await signInWithClaims(auth, { teamId: 'stale-from', tenantId: TENANT });
    await db.doc(`teams/stale-from/members/${uid}`).set({ ...stamps, id: uid, teamId: 'stale-from', displayName: 'Ada', consentVersion: '2026-10', consentAt: now, joinedAt: now });
    await db.doc('teams/stale-from').update({ memberCount: 1 });
    await db.doc(`joinAttempts/${uid}`).set({ teamId: 'stale-from' });
    expect((await call('moveMember', { uid, fromTeamId: 'stale-from', toTeamId: 'stale-to' }, organiser)).body.error).toBeUndefined();

    const location = { lat: 52.5, lng: 13.4, accuracy: 10 };
    const { body } = await call('submitTask', { taskId: 'stale-gps', location }, idToken);
    expect(body.error?.status).toBe('PERMISSION_DENIED');
    expect((await db.doc('teams/stale-from').get()).get('score')).toBe(0);
    expect((await db.doc('submissions/stale-from_stale-gps').get()).exists).toBe(false);
  });
});
