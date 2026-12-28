// #170 and #147: edge cases in joining, leaving, moving and addEmail.
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT_ID, callFunction, signInAnonymously, signInWithClaims } from './emulator';

const TENANT = 'edge-org';
const now = new Date();
const stamps = { tenantId: TENANT, createdAt: now, updatedAt: now };

let app: App;
let db: Firestore;
let auth: Auth;
let organiser: string;
let teamCount = 0;

const join = (code: string, idToken: string) =>
  callFunction<{ teamId: string }>('joinTeam', { code, displayName: 'Ada', consentVersion: '2026-10' }, idToken);

async function makeTeam(fields: Record<string, unknown> = {}) {
  const id = `edge-team-${++teamCount}`;
  const accessCode = `EDGE${'ABCDEFGHJK'[Math.floor(teamCount / 10)]}${'ABCDEFGHJK'[teamCount % 10]}AA`;
  await db.doc(`teams/${id}`).set({
    ...stamps, eventId: 'edge-event', accessCode, teamName: id,
    memberCount: 0, score: 0, completedTaskIds: [], isActive: true, ...fields,
  });
  return { id, accessCode };
}

/** A fresh ID token for this uid, carrying its current claims. */
async function freshToken(uid: string) {
  const token = await auth.createCustomToken(uid);
  const response = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, returnSecureToken: true }) },
  );
  return ((await response.json()) as { idToken: string }).idToken;
}

/** A player who joined a new team through joinTeam, with a token that carries the join claims. */
async function joinedPlayer() {
  const team = await makeTeam();
  const { uid, idToken } = await signInAnonymously();
  expect((await join(team.accessCode, idToken)).body.error).toBeUndefined();
  return { uid, team, idToken: await freshToken(uid) };
}

beforeAll(async () => {
  app = initializeApp({ projectId: PROJECT_ID }, 'joinEdgeCases-test');
  db = getFirestore(app);
  auth = getAuth(app);
  await db.doc(`tenants/${TENANT}`).set({ ...stamps, name: 'Edge Org', slug: TENANT, primaryColor: '#000000', isActive: true });
  await db.doc('events/edge-event').set({
    ...stamps, name: 'Edge Event', startDate: now, endDate: new Date(now.getTime() + 86_400_000), isActive: true,
    maxTeamSize: 4, mapCenter: { lat: 52.52, lng: 13.405 }, mapZoom: 13,
  });
  await db.doc('events/edge-capped').set({
    ...stamps, name: 'Capped Event', startDate: now, endDate: new Date(now.getTime() + 86_400_000), isActive: true,
    maxTeams: 2, mapCenter: { lat: 52.52, lng: 13.405 }, mapZoom: 13,
  });
  await db.doc('tasks/edge-gps').set({
    ...stamps, eventId: 'edge-event', title: 'GPS', description: 'GPS', type: 'GPS', points: 10,
    requiresPhoto: false, requiresVideo: false, requiresText: false, isActive: true,
  });
  organiser = (await signInWithClaims(auth, { staffTenantId: TENANT, staffRole: 'organiser' })).idToken;
});

afterAll(async () => {
  await deleteApp(app);
});

describe('joinTeam code input (#170 item 2)', () => {
  it('accepts a code typed with an inner space or dash', async () => {
    const team = await makeTeam();
    const spaced = `${team.accessCode.slice(0, 4)} ${team.accessCode.slice(4)}`.toLowerCase();
    const dashed = `${team.accessCode.slice(0, 4)}-${team.accessCode.slice(4)}`;

    const first = await join(spaced, (await signInAnonymously()).idToken);
    const second = await join(dashed, (await signInAnonymously()).idToken);

    expect(first.body.result?.teamId).toBe(team.id);
    expect(second.body.result?.teamId).toBe(team.id);
  });
});

describe('addEmail with a stale token (#170 item 3)', () => {
  it('does not create a member doc on a team the caller has left', async () => {
    const { uid, team, idToken } = await joinedPlayer();
    await auth.updateUser(uid, { email: 'ada@example.com', emailVerified: true });
    const staleToken = await freshToken(uid); // has the email and still names the team
    expect((await callFunction('leaveTeam', {}, idToken)).body.error).toBeUndefined();

    const response = await callFunction('addEmail', {}, staleToken);

    expect(response.body.error?.status).toBe('FAILED_PRECONDITION');
    expect((await db.doc(`teams/${team.id}/members/${uid}`).get()).exists).toBe(false);
  });
});

describe('claims after overlapping calls (#170 item 4)', () => {
  it('a team claim left behind by an overlapping call does not lock the player out', async () => {
    const { uid, idToken } = await joinedPlayer();
    const left = await makeTeam();
    expect((await callFunction('leaveTeam', {}, idToken)).body.error).toBeUndefined();
    // What a moveMember claims write landing after leaveTeam leaves behind
    await auth.setCustomUserClaims(uid, { teamId: left.id, tenantId: TENANT, eventId: 'edge-event' });
    const next = await makeTeam();

    const response = await join(next.accessCode, await freshToken(uid));

    expect(response.body.result?.teamId).toBe(next.id);
    expect((await auth.getUser(uid)).customClaims).toEqual({ teamId: next.id, tenantId: TENANT, eventId: 'edge-event' });
  });
});

describe('moveMember (#170 item 5)', () => {
  it('refuses a move into a team that is switched off', async () => {
    const { uid, team } = await joinedPlayer();
    const off = await makeTeam({ isActive: false });

    const { body } = await callFunction('moveMember', { uid, fromTeamId: team.id, toTeamId: off.id }, organiser);

    expect(body.error?.status).toBe('FAILED_PRECONDITION');
    expect((await db.doc(`teams/${team.id}/members/${uid}`).get()).exists).toBe(true);
  });

  it('saves nothing and says so when the player account is gone', async () => {
    const { uid, team } = await joinedPlayer();
    const target = await makeTeam();
    await auth.deleteUser(uid);

    const { body } = await callFunction('moveMember', { uid, fromTeamId: team.id, toTeamId: target.id }, organiser);

    expect(body.error?.status).toBe('NOT_FOUND');
    expect((await db.doc(`teams/${team.id}/members/${uid}`).get()).exists).toBe(true);
    expect((await db.doc(`teams/${target.id}/members/${uid}`).get()).exists).toBe(false);
  });
});

describe('createTeams and event.maxTeams (#170 item 5)', () => {
  it('refuses teams past the event limit', async () => {
    const create = (names: string[]) => callFunction('createTeams', { eventId: 'edge-capped', names }, organiser);

    expect((await create(['One'])).body.error).toBeUndefined();
    const tooMany = await create(['Two', 'Three']);
    const fits = await create(['Two']);

    expect(tooMany.body.error?.status).toBe('FAILED_PRECONDITION');
    expect(fits.body.error).toBeUndefined();
    expect((await db.collection('teams').where('eventId', '==', 'edge-capped').count().get()).data().count).toBe(2);
  });
});

describe('submitTask after leaving (#147)', () => {
  it('refuses a token from before leaveTeam', async () => {
    const { team, idToken } = await joinedPlayer();
    expect((await callFunction('leaveTeam', {}, idToken)).body.error).toBeUndefined();

    const { body } = await callFunction('submitTask', { taskId: 'edge-gps', location: { lat: 52.52, lng: 13.405, accuracy: 10 } }, idToken);

    expect(body.error?.status).toBe('PERMISSION_DENIED');
    expect((await db.doc(`submissions/${team.id}_edge-gps`).get()).exists).toBe(false);
  });
});
