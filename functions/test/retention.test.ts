// I3 (#100): media is deleted 30 days after an event ends, member data 90
// days after. runRetention takes the clock, so a fake "now" stands in for
// the daily schedule. deleteMyData lets a player delete their own data.
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runRetention } from '../src/retention';
import { PROJECT_ID, callFunction, signInWithClaims } from './emulator';

const TENANT = 'retention-org';
const DAY = 86_400_000;
const BUCKET = `${PROJECT_ID}.appspot.com`;
const ended = new Date('2026-06-01T20:00:00Z');
const stamps = { tenantId: TENANT, createdAt: ended, updatedAt: ended };
const at = (days: number) => new Date(ended.getTime() + days * DAY);

let app: App;
let db: Firestore;
let auth: Auth;
let count = 0;

const file = (path: string) => getStorage(app).bucket().file(path);
const exists = async (path: string) => (await file(path).exists())[0];
const docExists = async (path: string) => (await db.doc(path).get()).exists;

/** An event that ended at `ended`, with a team, a member and a photo submission. */
async function finishedEvent(endDate = ended) {
  const eventId = `retention-event-${++count}`;
  const teamId = `${eventId}-team`;
  const mediaPath = `submissions/${TENANT}/${eventId}/${teamId}/photo`;
  await db.doc(`events/${eventId}`).set({ ...stamps, name: 'Event', isActive: true, mapCenter: { lat: 52.5, lng: 13.4 }, mapZoom: 13, startDate: new Date(endDate.getTime() - DAY), endDate });
  await db.doc(`teams/${teamId}`).set({ ...stamps, eventId, accessCode: `RET${count}`, teamName: 'Owls', memberCount: 1, score: 20, completedTaskIds: ['photo'], isActive: true });
  const { uid } = await signInWithClaims(auth, { teamId, tenantId: TENANT });
  await db.doc(`teams/${teamId}/members/${uid}`).set({ ...stamps, id: uid, teamId, displayName: 'Ada', email: 'ada@example.org', consentVersion: '2026-10', consentAt: ended, joinedAt: ended });
  await db.doc(`joinAttempts/${uid}`).set({ teamId });
  await db.doc(`submissions/${teamId}_photo`).set({ ...stamps, eventId, teamId, taskId: 'photo', submittedBy: uid, mediaPath, submittedLocation: { lat: 52.5, lng: 13.4, accuracy: 5 }, status: 'approved', pointsAwarded: 20, submittedAt: ended });
  await db.doc(`leaderboard/${eventId}/entries/${teamId}`).set({ teamName: 'Owls', score: 20, tasksCompleted: 1, lastUpdated: ended });
  await file(mediaPath).save(Buffer.from([0xff, 0xd8, 0xff]), { contentType: 'image/jpeg' });
  return { eventId, teamId, uid, mediaPath, submission: `submissions/${teamId}_photo` };
}

/** Signs the player of a game in and calls deleteMyData for them. */
async function deleteMyDataAs(uid: string) {
  const token = await auth.createCustomToken(uid);
  const response = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, returnSecureToken: true }) },
  );
  const { idToken } = (await response.json()) as { idToken: string };
  return callFunction('deleteMyData', {}, idToken);
}

/** Adds the uid as a member of a new team at its own event. */
async function alsoOn(uid: string, endDate: Date) {
  const eventId = `retention-extra-${++count}`;
  const teamId = `${eventId}-team`;
  await db.doc(`events/${eventId}`).set({ ...stamps, name: 'Extra', isActive: true, mapCenter: { lat: 52.5, lng: 13.4 }, mapZoom: 13, startDate: new Date(endDate.getTime() - DAY), endDate });
  await db.doc(`teams/${teamId}`).set({ ...stamps, eventId, accessCode: `EXT${count}`, teamName: 'Larks', memberCount: 1, score: 0, completedTaskIds: [], isActive: true });
  await db.doc(`teams/${teamId}/members/${uid}`).set({ ...stamps, id: uid, teamId, displayName: 'Ada', joinedAt: endDate });
  return { eventId, teamId };
}

async function eventually(check: () => Promise<boolean>) {
  for (let i = 0; i < 40; i++) {
    if (await check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

beforeAll(async () => {
  // The default app, which runRetention uses like a deployed function would
  app = initializeApp({ projectId: PROJECT_ID, storageBucket: BUCKET });
  db = getFirestore(app);
  auth = getAuth(app);
});

afterAll(async () => {
  await deleteApp(app);
});

describe('runRetention', () => {
  it('keeps everything for 30 days after the end', async () => {
    const game = await finishedEvent();
    await runRetention(at(29));
    expect(await exists(game.mediaPath)).toBe(true);
    expect(await docExists(`teams/${game.teamId}/members/${game.uid}`)).toBe(true);
  });

  it('deletes media after 30 days and keeps member data', async () => {
    const game = await finishedEvent();
    await runRetention(at(31));
    expect(await exists(game.mediaPath)).toBe(false);
    expect((await db.doc(game.submission).get()).data()).toMatchObject({ status: 'approved', pointsAwarded: 20 });
    expect((await db.doc(game.submission).get()).get('mediaPath')).toBeUndefined();
    expect(await docExists(`teams/${game.teamId}/members/${game.uid}`)).toBe(true);
  });

  it('deletes member data after 90 days; team names and scores stay', async () => {
    const game = await finishedEvent();
    await runRetention(at(91));
    expect(await docExists(`teams/${game.teamId}/members/${game.uid}`)).toBe(false);
    expect(await docExists(`joinAttempts/${game.uid}`)).toBe(false);
    const submission = (await db.doc(game.submission).get()).data()!;
    expect(submission.submittedBy).toBeUndefined();
    expect(submission.submittedLocation).toBeUndefined();
    await expect(auth.getUser(game.uid)).rejects.toThrow();
    expect((await db.doc(`teams/${game.teamId}`).get()).data()).toMatchObject({ teamName: 'Owls', score: 20 });
    expect((await db.doc(`leaderboard/${game.eventId}/entries/${game.teamId}`).get()).data()).toMatchObject({ teamName: 'Owls', score: 20 });
  });

  it('leaves events that are still running or ended recently', async () => {
    const running = await finishedEvent(at(200));
    await runRetention(at(120));
    expect(await exists(running.mediaPath)).toBe(true);
    expect(await docExists(`teams/${running.teamId}/members/${running.uid}`)).toBe(true);
  });

  it('never deletes a staff account, only its member record', async () => {
    const game = await finishedEvent();
    await auth.setCustomUserClaims(game.uid, { teamId: game.teamId, tenantId: TENANT, staffTenantId: TENANT, staffRole: 'organiser' });
    await runRetention(at(91));
    expect(await docExists(`teams/${game.teamId}/members/${game.uid}`)).toBe(false);
    expect((await auth.getUser(game.uid)).customClaims).toMatchObject({ staffTenantId: TENANT });
  });

  it('running twice is safe', async () => {
    const game = await finishedEvent();
    await runRetention(at(91));
    await expect(runRetention(at(92))).resolves.not.toThrow();
    expect(await docExists(`teams/${game.teamId}`)).toBe(true);
  });

  it('a player who has since joined a later event keeps their account and one-team record', async () => {
    const game = await finishedEvent();
    const later = await finishedEvent(at(80));
    // The same player joined a team at the later event (joinTeam moves the claims and the record)
    await auth.setCustomUserClaims(game.uid, { teamId: later.teamId, tenantId: TENANT });
    await db.doc(`joinAttempts/${game.uid}`).set({ teamId: later.teamId });
    await runRetention(at(91));
    expect(await docExists(`teams/${game.teamId}/members/${game.uid}`)).toBe(false);
    expect((await db.doc(`joinAttempts/${game.uid}`).get()).get('teamId')).toBe(later.teamId);
    expect((await auth.getUser(game.uid)).customClaims).toMatchObject({ teamId: later.teamId });
  });

  it('deletes many members in one run', async () => {
    const game = await finishedEvent();
    const uids: string[] = [];
    for (let i = 0; i < 12; i++) {
      const { uid } = await signInWithClaims(auth, { teamId: game.teamId, tenantId: TENANT });
      await db.doc(`teams/${game.teamId}/members/${uid}`).set({ ...stamps, id: uid, teamId: game.teamId, displayName: `P${i}` });
      await db.doc(`joinAttempts/${uid}`).set({ teamId: game.teamId });
      uids.push(uid);
    }
    await runRetention(at(91));
    expect((await db.collection(`teams/${game.teamId}/members`).get()).size).toBe(0);
    for (const uid of uids) {
      expect(await docExists(`joinAttempts/${uid}`)).toBe(false);
      await expect(auth.getUser(uid)).rejects.toThrow();
    }
  });

  it('deletes wrong-code records of players who never joined, after a day', async () => {
    const run = at(91);
    await db.doc('joinAttempts/never-joined-old').set({ failures: 2, windowStart: run.getTime() - 2 * DAY });
    await db.doc('joinAttempts/never-joined-new').set({ failures: 1, windowStart: run.getTime() - 60_000 });
    await db.doc('joinAttempts/joined-with-failures').set({ failures: 1, windowStart: run.getTime() - 2 * DAY, teamId: 'some-team' });
    await runRetention(run);
    expect(await docExists('joinAttempts/never-joined-old')).toBe(false);
    expect(await docExists('joinAttempts/never-joined-new')).toBe(true);
    expect(await docExists('joinAttempts/joined-with-failures')).toBe(true);
  });
});

describe('deleteMyData', () => {
  it('deletes the caller\'s member record, account and personal fields; the team keeps its points', async () => {
    const game = await finishedEvent(at(400));
    const token = await auth.createCustomToken(game.uid);
    const response = await fetch(
      'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, returnSecureToken: true }) },
    );
    const { idToken } = (await response.json()) as { idToken: string };

    const { body } = await callFunction('deleteMyData', {}, idToken);
    expect(body.error).toBeUndefined();
    expect(await docExists(`teams/${game.teamId}/members/${game.uid}`)).toBe(false);
    expect(await docExists(`joinAttempts/${game.uid}`)).toBe(false);
    expect((await db.doc(game.submission).get()).get('submittedBy')).toBeUndefined();
    await expect(auth.getUser(game.uid)).rejects.toThrow();
    expect((await db.doc(`teams/${game.teamId}`).get()).data()).toMatchObject({ score: 20, memberCount: 0 });
  });

  it('refuses a signed-out caller', async () => {
    expect((await callFunction('deleteMyData', {})).body.error?.status).toBe('UNAUTHENTICATED');
  });

  it('logs the deletion, and the nightly run deletes the data again after a backup restore', async () => {
    const game = await finishedEvent(at(400));
    const token = await auth.createCustomToken(game.uid);
    const response = await fetch(
      'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, returnSecureToken: true }) },
    );
    const { idToken } = (await response.json()) as { idToken: string };
    await callFunction('deleteMyData', {}, idToken);
    const record = (await db.doc(`deletions/${game.uid}`).get()).data()!;
    expect(record.teamId).toBe(game.teamId);
    expect(Object.keys(record).sort()).toEqual(['deletedAt', 'teamId']);

    // A restore from a backup made before the deletion brings the data back
    await db.doc(`teams/${game.teamId}/members/${game.uid}`).set({ ...stamps, id: game.uid, teamId: game.teamId, displayName: 'Ada' });
    await db.doc(`joinAttempts/${game.uid}`).set({ teamId: game.teamId });
    await db.doc(game.submission).update({ submittedBy: game.uid });
    await runRetention(new Date());
    expect(await docExists(`teams/${game.teamId}/members/${game.uid}`)).toBe(false);
    expect(await docExists(`joinAttempts/${game.uid}`)).toBe(false);
    expect((await db.doc(game.submission).get()).get('submittedBy')).toBeUndefined();
  });

  it('forgets deletion records once no backup can hold the data (45 days)', async () => {
    await db.doc('deletions/old-uid').set({ teamId: 'gone', deletedAt: new Date(Date.now() - 46 * DAY) });
    await db.doc('deletions/new-uid').set({ teamId: 'gone', deletedAt: new Date(Date.now() - 10 * DAY) });
    await runRetention(new Date());
    expect(await docExists('deletions/old-uid')).toBe(false);
    expect(await docExists('deletions/new-uid')).toBe(true);
  });
});

describe('retention review fixes (#123)', () => {
  it('deleteMyData deletes the member docs at every team, also when the token names a stale team', async () => {
    const game = await finishedEvent(at(400));
    const extra = await alsoOn(game.uid, at(500));
    await db.doc(`joinAttempts/${game.uid}`).set({ teamId: extra.teamId });
    expect((await deleteMyDataAs(game.uid)).body.error).toBeUndefined();
    expect(await docExists(`teams/${game.teamId}/members/${game.uid}`)).toBe(false);
    expect(await docExists(`teams/${extra.teamId}/members/${game.uid}`)).toBe(false);
    expect((await db.doc(`teams/${extra.teamId}`).get()).get('memberCount')).toBe(0);
  });

  it('the nightly run keeps the account of a player still on a team at a running event', async () => {
    const game = await finishedEvent();
    await alsoOn(game.uid, at(400));
    await runRetention(at(91));
    expect(await docExists(`teams/${game.teamId}/members/${game.uid}`)).toBe(false);
    await expect(auth.getUser(game.uid)).resolves.toBeDefined();
  });

  it('the replay leaves data created after the deletion alone', async () => {
    const game = await finishedEvent(at(400));
    const deletedAt = new Date(Date.now() - DAY);
    await db.doc(`deletions/${game.uid}`).set({ teamId: game.teamId, deletedAt });
    const fresh = new Date();
    await db.doc(`teams/${game.teamId}/members/${game.uid}`).update({ joinedAt: fresh });
    await db.doc(game.submission).update({ submittedAt: fresh });
    await auth.setCustomUserClaims(game.uid, { teamId: game.teamId, tenantId: TENANT, staffTenantId: TENANT, staffRole: 'organiser' });
    await runRetention(new Date());
    expect(await docExists(`teams/${game.teamId}/members/${game.uid}`)).toBe(true);
    expect(await docExists(`joinAttempts/${game.uid}`)).toBe(true);
    expect((await db.doc(game.submission).get()).get('submittedBy')).toBe(game.uid);
  });

  it('a deletion record whose team is gone neither fails the run nor blocks the next record', async () => {
    const ghostUid = `ghost-${++count}`;
    await db.doc(`teams/ghost-team-${count}/members/${ghostUid}`).set({ id: ghostUid, teamId: `ghost-team-${count}`, displayName: 'Ghost' });
    await db.doc(`deletions/${ghostUid}`).set({ teamId: `ghost-team-${count}`, deletedAt: new Date() });
    const game = await finishedEvent(at(400));
    await db.doc(`deletions/${game.uid}`).set({ teamId: game.teamId, deletedAt: new Date() });
    await expect(runRetention(new Date())).resolves.toBeUndefined();
    expect(await docExists(`teams/ghost-team-${count - 1}/members/${ghostUid}`)).toBe(false);
    expect(await docExists(`teams/${game.teamId}/members/${game.uid}`)).toBe(false);
  });

  it('the replay finishes an account deletion that failed, but keeps staff accounts', async () => {
    const player = await finishedEvent(at(400));
    const staff = await finishedEvent(at(400));
    await auth.setCustomUserClaims(staff.uid, { teamId: staff.teamId, tenantId: TENANT, staffTenantId: TENANT, staffRole: 'organiser' });
    for (const uid of [player.uid, staff.uid]) await db.doc(`deletions/${uid}`).set({ teamId: null, deletedAt: new Date() });
    await runRetention(new Date());
    await expect(auth.getUser(player.uid)).rejects.toThrow();
    expect((await auth.getUser(staff.uid)).customClaims).toMatchObject({ staffRole: 'organiser', teamId: staff.teamId });
  });

  it('deleting an event deletes its media and member data at once', async () => {
    const game = await finishedEvent(at(400));
    await db.doc(`events/${game.eventId}`).delete();
    expect(await eventually(async () => !(await docExists(`teams/${game.teamId}/members/${game.uid}`)))).toBe(true);
    expect(await eventually(async () => !(await exists(game.mediaPath)))).toBe(true);
  });

  it('an event whose end moves later after the clean-up is cleaned up again for the new end', async () => {
    const game = await finishedEvent();
    await runRetention(at(91));
    await db.doc(`events/${game.eventId}`).update({ endDate: at(100) });
    await db.doc(`teams/${game.teamId}/members/second`).set({ id: 'second', teamId: game.teamId, displayName: 'Bo', joinedAt: at(99) });
    await file(game.mediaPath).save(Buffer.from([0xff, 0xd8, 0xff]), { contentType: 'image/jpeg' });
    await runRetention(at(191));
    expect(await docExists(`teams/${game.teamId}/members/second`)).toBe(false);
    expect(await exists(game.mediaPath)).toBe(false);
  });
});
