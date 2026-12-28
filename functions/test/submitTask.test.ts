import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT_ID, callFunction, signInAnonymously } from './emulator';

interface SubmitResult {
  outcome: 'completed' | 'already-done' | 'wrong';
  pointsAwarded: number;
  isFuzzyMatch: boolean;
  attemptsLeft?: number;
}

const TENANT = 'submit-org';
const BUCKET = `${PROJECT_ID}.appspot.com`;
const HOUR = 60 * 60 * 1000;
const now = new Date();
const stamps = { tenantId: TENANT, createdAt: now, updatedAt: now };
const BERLIN = { lat: 52.52, lng: 13.405, accuracy: 12 };

let app: App;
let db: Firestore;
let teamCount = 0;

const submit = (data: Record<string, unknown>, idToken?: string) =>
  callFunction<SubmitResult>('submitTask', data, idToken);

/** A fresh team in this event and one member with a token carrying the join claims. */
async function member(eventId = 'submit-event') {
  const teamId = `submit-team-${++teamCount}`;
  await db.doc(`teams/${teamId}`).set({
    ...stamps, eventId, accessCode: `SUBMIT${teamCount}`, teamName: `Team ${teamCount}`,
    memberCount: 1, score: 0, completedTaskIds: [], isActive: true,
  });
  const { uid } = await signInAnonymously();
  await getAuth(app).setCustomUserClaims(uid, { teamId, tenantId: TENANT });
  const token = await getAuth(app).createCustomToken(uid);
  const response = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, returnSecureToken: true }) },
  );
  const { idToken } = (await response.json()) as { idToken: string };
  return { uid, teamId, idToken };
}

async function seedTask(id: string, fields: Record<string, unknown>) {
  await db.doc(`tasks/${id}`).set({
    ...stamps, eventId: 'submit-event', title: id, description: id, points: 20,
    requiresPhoto: false, requiresVideo: false, requiresText: false, isActive: true, ...fields,
  });
}

const team = async (teamId: string) => (await db.doc(`teams/${teamId}`).get()).data()!;

beforeAll(async () => {
  app = initializeApp({ projectId: PROJECT_ID, storageBucket: BUCKET }, 'submitTask-test');
  db = getFirestore(app);
  const event = { ...stamps, name: 'Event', isActive: true, mapCenter: { lat: 52.52, lng: 13.405 }, mapZoom: 13 };
  await db.doc(`tenants/${TENANT}`).set({ ...stamps, name: 'Submit Org', slug: TENANT, primaryColor: '#000000', isActive: true });
  await db.doc('events/submit-event').set({ ...event, startDate: new Date(now.getTime() - HOUR), endDate: new Date(now.getTime() + 24 * HOUR) });
  await db.doc('events/submit-other').set({ ...event, startDate: new Date(now.getTime() - HOUR), endDate: new Date(now.getTime() + 24 * HOUR) });
  await db.doc('events/submit-ended').set({ ...event, startDate: new Date(now.getTime() - 48 * HOUR), endDate: new Date(now.getTime() - HOUR) });

  await seedTask('submit-quiz', { type: 'QUIZ', points: 15, quizType: 'text', requiresText: true });
  await db.doc('tasks/submit-quiz/private/answer').set({ quizCorrectAnswer: 'Spree' });
  await seedTask('submit-gps', { type: 'GPS', points: 10, coordinates: { lat: 52.5163, lng: 13.3777 }, radius: 50 });
  await seedTask('submit-photo', { type: 'PHOTO', requiresPhoto: true });
  await seedTask('submit-inactive', { type: 'GPS', isActive: false });
  await seedTask('submit-other-event', { type: 'GPS', eventId: 'submit-other' });
  await seedTask('submit-ended-task', { type: 'GPS', eventId: 'submit-ended' });
});

afterAll(async () => {
  await deleteApp(app);
});

describe('submitTask', () => {
  it('rejects a signed-out caller', async () => {
    expect((await submit({ taskId: 'submit-gps', location: BERLIN })).body.error?.status).toBe('UNAUTHENTICATED');
  });

  it('rejects a player who is not on a team', async () => {
    const { idToken } = await signInAnonymously();
    const response = await submit({ taskId: 'submit-gps', location: BERLIN }, idToken);
    expect(response.body.error?.status).toBe('PERMISSION_DENIED');
  });

  it('awards a correct quiz answer once and updates team, submission and leaderboard', async () => {
    const { uid, teamId, idToken } = await member();

    const response = await submit({ taskId: 'submit-quiz', answer: ' spree ' }, idToken);

    expect(response.body.result).toEqual({ outcome: 'completed', pointsAwarded: 15, isFuzzyMatch: false });
    const teamDoc = await team(teamId);
    expect(teamDoc.score).toBe(15);
    expect(teamDoc.completedTaskIds).toEqual(['submit-quiz']);
    const submission = (await db.doc(`submissions/${teamId}_submit-quiz`).get()).data()!;
    expect(submission).toMatchObject({
      tenantId: TENANT, eventId: 'submit-event', taskId: 'submit-quiz', teamId,
      submittedBy: uid, textResponse: 'spree', status: 'approved', pointsAwarded: 15,
    });
    const entry = (await db.doc(`leaderboard/submit-event/entries/${teamId}`).get()).data()!;
    expect(entry).toMatchObject({ teamName: teamDoc.teamName, score: 15, tasksCompleted: 1 });
  });

  it('gives 95% of the points for a typo', async () => {
    const { idToken } = await member();
    const response = await submit({ taskId: 'submit-quiz', answer: 'Sprre' }, idToken);
    expect(response.body.result).toEqual({ outcome: 'completed', pointsAwarded: 14, isFuzzyMatch: true });
  });

  it('returns "wrong" with the tries left for a wrong answer and scores nothing', async () => {
    const { teamId, idToken } = await member();

    const response = await submit({ taskId: 'submit-quiz', answer: 'Rhine' }, idToken);

    expect(response.body.result).toEqual({ outcome: 'wrong', pointsAwarded: 0, isFuzzyMatch: false, attemptsLeft: 2 });
    expect((await db.doc(`submissions/${teamId}_submit-quiz`).get()).exists).toBe(false);
    expect((await team(teamId)).score).toBe(0);
    expect((await db.doc(`leaderboard/submit-event/entries/${teamId}`).get()).exists).toBe(false);
  });

  it('allows 3 wrong answers per team and task, then refuses even the right one', async () => {
    const { teamId, idToken } = await member();
    for (const attemptsLeft of [2, 1, 0]) {
      const response = await submit({ taskId: 'submit-quiz', answer: 'Rhine' }, idToken);
      expect(response.body.result).toMatchObject({ outcome: 'wrong', attemptsLeft });
    }

    const right = await submit({ taskId: 'submit-quiz', answer: 'Spree' }, idToken);

    expect(right.body.error?.status).toBe('RESOURCE_EXHAUSTED');
    expect((await team(teamId)).score).toBe(0);
  });

  it('counts parallel wrong answers one by one', async () => {
    const { idToken } = await member();

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => submit({ taskId: 'submit-quiz', answer: 'Rhine' }, idToken)),
    );

    expect(responses.filter((response) => response.body.result?.outcome === 'wrong')).toHaveLength(3);
    expect(responses.filter((response) => response.body.error?.status === 'RESOURCE_EXHAUSTED')).toHaveLength(2);
  });

  it('treats a second submit as already done and awards nothing more', async () => {
    const { teamId, idToken } = await member();
    await submit({ taskId: 'submit-quiz', answer: 'Spree' }, idToken);

    const again = await submit({ taskId: 'submit-quiz', answer: 'Spree' }, idToken);

    expect(again.body.result).toEqual({ outcome: 'already-done', pointsAwarded: 15, isFuzzyMatch: false });
    expect((await team(teamId)).score).toBe(15);
  });

  it('awards the points once when the same task is submitted in parallel', async () => {
    const { teamId, idToken } = await member();

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => submit({ taskId: 'submit-quiz', answer: 'Spree' }, idToken)),
    );

    const outcomes = responses.map((response) => response.body.result?.outcome).sort();
    expect(outcomes).toEqual(['already-done', 'already-done', 'already-done', 'already-done', 'completed']);
    expect((await team(teamId)).score).toBe(15);
    expect((await team(teamId)).completedTaskIds).toEqual(['submit-quiz']);
    expect((await db.doc(`leaderboard/submit-event/entries/${teamId}`).get()).get('tasksCompleted')).toBe(1);
  });

  it('refuses a task from another event', async () => {
    const { idToken } = await member();
    const response = await submit({ taskId: 'submit-other-event', location: BERLIN }, idToken);
    expect(response.body.error?.status).toBe('NOT_FOUND');
  });

  it('refuses an inactive or missing task', async () => {
    const { idToken } = await member();
    expect((await submit({ taskId: 'submit-inactive', location: BERLIN }, idToken)).body.error?.status).toBe('NOT_FOUND');
    expect((await submit({ taskId: 'no-such-task', location: BERLIN }, idToken)).body.error?.status).toBe('NOT_FOUND');
  });

  it('refuses a submit after the event has ended', async () => {
    const { teamId, idToken } = await member('submit-ended');
    const response = await submit({ taskId: 'submit-ended-task', location: BERLIN }, idToken);
    expect(response.body.error?.status).toBe('FAILED_PRECONDITION');
    expect((await team(teamId)).score).toBe(0);
  });

  it('stores the reported position of a GPS task without a radius check', async () => {
    const { teamId, idToken } = await member();
    const farAway = { lat: 48.137, lng: 11.575, accuracy: 30 };

    const response = await submit({ taskId: 'submit-gps', location: farAway }, idToken);

    expect(response.body.result?.outcome).toBe('completed');
    const submission = (await db.doc(`submissions/${teamId}_submit-gps`).get()).data()!;
    expect(submission.submittedLocation).toEqual(farAway);
  });

  it('needs a position for a GPS task', async () => {
    const { idToken } = await member();
    expect((await submit({ taskId: 'submit-gps' }, idToken)).body.error?.status).toBe('INVALID_ARGUMENT');
    const bad = { lat: 500, lng: 13, accuracy: 5 };
    expect((await submit({ taskId: 'submit-gps', location: bad }, idToken)).body.error?.status).toBe('INVALID_ARGUMENT');
  });

  it('needs the photo in storage before a photo task counts', async () => {
    const { teamId, idToken } = await member();
    const response = await submit({ taskId: 'submit-photo' }, idToken);
    expect(response.body.error?.status).toBe('FAILED_PRECONDITION');
    expect((await team(teamId)).score).toBe(0);
  });

  it('approves a photo at once, with the storage path of the upload', async () => {
    const { teamId, idToken } = await member();
    const path = `submissions/${TENANT}/submit-event/${teamId}/submit-photo`;
    await getStorage(app).bucket(BUCKET).file(path).save(Buffer.from('jpeg'), { contentType: 'image/jpeg' });

    const response = await submit({ taskId: 'submit-photo', location: BERLIN }, idToken);

    expect(response.body.result).toEqual({ outcome: 'completed', pointsAwarded: 20, isFuzzyMatch: false });
    const submission = (await db.doc(`submissions/${teamId}_submit-photo`).get()).data()!;
    expect(submission).toMatchObject({ status: 'approved', pointsAwarded: 20, mediaPath: path, submittedLocation: BERLIN });
  });

  it('refuses a video upload for a photo task', async () => {
    const { teamId, idToken } = await member();
    const path = `submissions/${TENANT}/submit-event/${teamId}/submit-photo`;
    await getStorage(app).bucket(BUCKET).file(path).save(Buffer.from('mp4'), { contentType: 'video/mp4' });

    const response = await submit({ taskId: 'submit-photo', location: BERLIN }, idToken);

    expect(response.body.error?.status).toBe('FAILED_PRECONDITION');
    expect((await team(teamId)).score).toBe(0);
  });
});

// #160: a check-in keeps its photo as proof, linked like a photo task's
describe('submitTask check-in photo', () => {
  it('stores the mediaPath of the photo a check-in uploaded', async () => {
    const { teamId, idToken } = await member();
    const path = `submissions/${TENANT}/submit-event/${teamId}/submit-gps`;
    await getStorage(app).bucket(BUCKET).file(path).save(Buffer.from('jpeg'), { contentType: 'image/jpeg' });

    const response = await submit({ taskId: 'submit-gps', location: BERLIN }, idToken);

    expect(response.body.result?.outcome).toBe('completed');
    const submission = (await db.doc(`submissions/${teamId}_submit-gps`).get()).data()!;
    expect(submission.mediaPath).toBe(path);
  });

  it('still completes a check-in without a photo, and stores no mediaPath', async () => {
    const { teamId, idToken } = await member();

    const response = await submit({ taskId: 'submit-gps', location: BERLIN }, idToken);

    expect(response.body.result?.outcome).toBe('completed');
    const submission = (await db.doc(`submissions/${teamId}_submit-gps`).get()).data()!;
    expect(submission.mediaPath).toBeUndefined();
  });
});
