// F6 (#88): pause, resume, end, freeze and unfreeze an event.
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT_ID, callFunction, signInWithClaims } from './emulator';
import { rebuildLeaderboard } from '../src/setEventState';
import { closedReason } from '../src/eventWindow';

const TENANT = 'state-org';
const HOUR = 3_600_000;
const now = new Date();
const stamps = { tenantId: TENANT, createdAt: now, updatedAt: now };
const BERLIN = { lat: 52.52, lng: 13.405, accuracy: 12 };

let app: App;
let db: Firestore;
let auth: Auth;
let organiser: string;
let otherStaff: string;
let count = 0;

const setState = (eventId: string, action: string, idToken?: string) => callFunction<{ ok: true }>('setEventState', { eventId, action }, idToken);

/** A running event with one GPS task and one team whose member token is returned. */
async function runningEvent() {
  const eventId = `state-event-${++count}`;
  await db.doc(`events/${eventId}`).set({ ...stamps, name: 'Event', isActive: true, mapCenter: { lat: 52.5, lng: 13.4 }, mapZoom: 13, startDate: new Date(now.getTime() - HOUR), endDate: new Date(now.getTime() + 24 * HOUR) });
  for (const task of ['a', 'b']) {
    await db.doc(`tasks/${eventId}-${task}`).set({ ...stamps, eventId, title: task, description: task, type: 'GPS', points: 10, requiresPhoto: false, requiresVideo: false, requiresText: false, isActive: true });
  }
  const teamId = `${eventId}-team`;
  await db.doc(`teams/${teamId}`).set({ ...stamps, eventId, accessCode: `STATE${count}`, teamName: 'Owls', memberCount: 1, score: 0, completedTaskIds: [], isActive: true });
  const { idToken } = await signInWithClaims(auth, { teamId, tenantId: TENANT });
  const submit = (task: string) => callFunction<{ outcome: string }>('submitTask', { taskId: `${eventId}-${task}`, location: BERLIN }, idToken);
  return { eventId, teamId, submit };
}

const event = async (eventId: string) => (await db.doc(`events/${eventId}`).get()).data()!;
const entry = async (eventId: string, teamId: string) => (await db.doc(`leaderboard/${eventId}/entries/${teamId}`).get()).data();

beforeAll(async () => {
  app = initializeApp({ projectId: PROJECT_ID }, 'eventState-test');
  db = getFirestore(app);
  auth = getAuth(app);
  await db.doc(`tenants/${TENANT}`).set({ ...stamps, name: 'State Org', slug: TENANT, primaryColor: '#000000', isActive: true });
  organiser = (await signInWithClaims(auth, { staffTenantId: TENANT, staffRole: 'organiser' })).idToken;
  otherStaff = (await signInWithClaims(auth, { staffTenantId: 'foreign-org', staffRole: 'owner' })).idToken;
});

afterAll(async () => {
  await deleteApp(app);
});

describe('setEventState', () => {
  it('pause makes submitTask refuse, resume opens it again', async () => {
    const { eventId, submit } = await runningEvent();
    await setState(eventId, 'pause', organiser);
    expect((await event(eventId)).isPaused).toBe(true);
    expect((await submit('a')).body.error?.status).toBe('FAILED_PRECONDITION');
    await setState(eventId, 'resume', organiser);
    expect((await submit('a')).body.result?.outcome).toBe('completed');
  });

  it('ending the event makes submitTask refuse new submissions', async () => {
    const { eventId, submit } = await runningEvent();
    await setState(eventId, 'end', organiser);
    const ended = await event(eventId);
    expect(ended.endDate.toDate().getTime()).toBeLessThanOrEqual(Date.now());
    expect((await submit('a')).body.error?.status).toBe('FAILED_PRECONDITION');
  });

  it('a frozen leaderboard stops moving while scores still count', async () => {
    const { eventId, teamId, submit } = await runningEvent();
    await submit('a');
    await setState(eventId, 'freeze', organiser);
    expect((await event(eventId)).leaderboardFrozen).toBe(true);
    await submit('b');
    expect((await db.doc(`teams/${teamId}`).get()).get('score')).toBe(20);
    expect(await entry(eventId, teamId)).toMatchObject({ score: 10, tasksCompleted: 1 });
  });

  it('unfreeze rebuilds the leaderboard from the team scores', async () => {
    const { eventId, teamId, submit } = await runningEvent();
    await setState(eventId, 'freeze', organiser);
    await submit('a');
    await submit('b');
    expect(await entry(eventId, teamId)).toBeUndefined();
    await setState(eventId, 'unfreeze', organiser);
    expect((await event(eventId)).leaderboardFrozen).toBe(false);
    expect(await entry(eventId, teamId)).toMatchObject({ teamName: 'Owls', score: 20, tasksCompleted: 2 });
  });

  it('a review while frozen leaves the board as it was', async () => {
    const { eventId, teamId, submit } = await runningEvent();
    await submit('a');
    await setState(eventId, 'freeze', organiser);
    await callFunction('reviewSubmission', { submissionId: `${teamId}_${eventId}-a`, decision: 'rejected' }, organiser);
    expect((await db.doc(`teams/${teamId}`).get()).get('score')).toBe(0);
    expect(await entry(eventId, teamId)).toMatchObject({ score: 10 });
  });

  it('entries copy the team\'s score, so a wrong entry is put right by the next score or review', async () => {
    const { eventId, teamId, submit } = await runningEvent();
    await submit('a');
    // An entry left behind by a race with unfreeze
    await db.doc(`leaderboard/${eventId}/entries/${teamId}`).set({ teamName: 'Owls', score: 3, tasksCompleted: 0, lastUpdated: now });
    await submit('b');
    expect(await entry(eventId, teamId)).toMatchObject({ teamName: 'Owls', score: 20, tasksCompleted: 2 });
    await db.doc(`leaderboard/${eventId}/entries/${teamId}`).update({ score: 99 });
    await callFunction('reviewSubmission', { submissionId: `${teamId}_${eventId}-a`, decision: 'rejected' }, organiser);
    expect(await entry(eventId, teamId)).toMatchObject({ score: 10, tasksCompleted: 1 });
  });

  it('unfreeze lists only teams that completed a task, like submitTask does', async () => {
    const { eventId, teamId, submit } = await runningEvent();
    await db.doc(`teams/${eventId}-idle`).set({ ...stamps, eventId, accessCode: `IDLE${count}`, teamName: 'Idle', memberCount: 1, score: 0, completedTaskIds: [], isActive: true });
    await setState(eventId, 'freeze', organiser);
    await submit('a');
    await setState(eventId, 'unfreeze', organiser);
    expect(await entry(eventId, teamId)).toMatchObject({ score: 10, tasksCompleted: 1 });
    expect(await entry(eventId, `${eventId}-idle`)).toBeUndefined();
  });

  it('refuses other tenants, players and unknown actions', async () => {
    const { eventId, teamId } = await runningEvent();
    const player = (await signInWithClaims(auth, { teamId, tenantId: TENANT })).idToken;
    expect((await setState(eventId, 'end', otherStaff)).body.error?.status).toBe('PERMISSION_DENIED');
    expect((await setState(eventId, 'end', player)).body.error?.status).toBe('PERMISSION_DENIED');
    expect((await setState(eventId, 'explode', organiser)).body.error?.status).toBe('INVALID_ARGUMENT');
    expect((await setState('nope', 'end', organiser)).body.error?.status).toBe('NOT_FOUND');
    expect((await event(eventId)).endDate.toDate().getTime()).toBeGreaterThan(Date.now());
  });

  it('unfreeze keeps the time a team last scored when its score did not change, so ties keep their order', async () => {
    const { eventId, teamId, submit } = await runningEvent();
    await submit('a');
    const scoredAt = (await entry(eventId, teamId))!.lastUpdated.toMillis();
    await setState(eventId, 'freeze', organiser);
    await setState(eventId, 'unfreeze', organiser);
    expect((await entry(eventId, teamId))!.lastUpdated.toMillis()).toBe(scoredAt);
    // A board that was never frozen keeps its times too
    await setState(eventId, 'unfreeze', organiser);
    expect((await entry(eventId, teamId))!.lastUpdated.toMillis()).toBe(scoredAt);
  });

  it('a rebuild writes nothing once the board is frozen again (unfreeze then freeze)', async () => {
    const { eventId, teamId, submit } = await runningEvent();
    await setState(eventId, 'freeze', organiser);
    await submit('a');
    // The second press landed after the flag was cleared and before the rebuild
    await db.doc(`events/${eventId}`).update({ leaderboardFrozen: true });
    await rebuildLeaderboard(db, eventId, TENANT, new Date());
    expect(await entry(eventId, teamId)).toBeUndefined();
  });

  it('end leaves an end time that has already passed as it was', async () => {
    const { eventId } = await runningEvent();
    const endedAt = new Date(now.getTime() - 30 * 60_000);
    await db.doc(`events/${eventId}`).update({ endDate: endedAt });
    expect((await setState(eventId, 'end', organiser)).body.error).toBeUndefined();
    expect((await event(eventId)).endDate.toDate().getTime()).toBe(endedAt.getTime());
  });

  it('end is refused before the event has started', async () => {
    const { eventId } = await runningEvent();
    const startsAt = new Date(now.getTime() + 2 * HOUR);
    await db.doc(`events/${eventId}`).update({ startDate: startsAt });
    expect((await setState(eventId, 'end', organiser)).body.error?.status).toBe('FAILED_PRECONDITION');
    expect((await event(eventId)).endDate.toDate().getTime()).toBeGreaterThan(startsAt.getTime());
  });
});

// submitTask checks the event window again inside its transaction (F6 review),
// with the same rule as the fast check before it
describe('closedReason', () => {
  const open = { isActive: true, startDate: new Date(now.getTime() - HOUR), endDate: new Date(now.getTime() + HOUR) };
  it('lets a submission through while the event runs', () => {
    expect(closedReason(open, {}, now)).toBeNull();
  });
  it('refuses a paused, ended, inactive or not yet started event', () => {
    expect(closedReason({ ...open, isPaused: true }, {}, now)).toBe('paused');
    expect(closedReason({ ...open, endDate: new Date(now.getTime() - 1) }, {}, now)).toBe('closed');
    expect(closedReason({ ...open, isActive: false }, {}, now)).toBe('closed');
    expect(closedReason({ ...open, startDate: new Date(now.getTime() + 1) }, {}, now)).toBe('closed');
    expect(closedReason(undefined, {}, now)).toBe('closed');
  });
  it('refuses a task outside its own window', () => {
    expect(closedReason(open, { unlockAt: new Date(now.getTime() + 1) }, now)).toBe('closed');
    expect(closedReason(open, { expiresAt: new Date(now.getTime() - 1) }, now)).toBe('closed');
  });
});
