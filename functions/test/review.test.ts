// F5 (#87): reviewSubmission approves or rejects and moves points once.
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT_ID, callFunction, signInWithClaims } from './emulator';

const TENANT = 'review-org';
const EVENT = 'review-event';
const BUCKET = `${PROJECT_ID}.appspot.com`;
const now = new Date();
const stamps = { tenantId: TENANT, createdAt: now, updatedAt: now };

let app: App;
let db: Firestore;
let organiser: string;
let otherStaff: string;
let count = 0;

const review = (data: Record<string, unknown>, idToken?: string) => callFunction<{ status: string }>('reviewSubmission', data, idToken);

/** A team that completed the photo task for 20 points, as submitTask leaves it. */
async function scoredTeam() {
  const teamId = `review-team-${++count}`;
  await db.doc(`teams/${teamId}`).set({ ...stamps, eventId: EVENT, accessCode: `REVIEW${count}`, teamName: `Team ${count}`, memberCount: 1, score: 25, completedTaskIds: ['review-photo', 'other-task'], isActive: true });
  await db.doc(`submissions/${teamId}_review-photo`).set({ ...stamps, id: `${teamId}_review-photo`, eventId: EVENT, taskId: 'review-photo', teamId, status: 'approved', pointsAwarded: 20, mediaPath: `submissions/${TENANT}/${EVENT}/${teamId}/review-photo`, submittedAt: now });
  await db.doc(`leaderboard/${EVENT}/entries/${teamId}`).set({ teamName: `Team ${count}`, score: 25, tasksCompleted: 2, lastUpdated: now });
  return { teamId, submissionId: `${teamId}_review-photo` };
}

const read = async (teamId: string, submissionId: string) => ({
  team: (await db.doc(`teams/${teamId}`).get()).data()!,
  entry: (await db.doc(`leaderboard/${EVENT}/entries/${teamId}`).get()).data()!,
  submission: (await db.doc(`submissions/${submissionId}`).get()).data()!,
});

beforeAll(async () => {
  app = initializeApp({ projectId: PROJECT_ID, storageBucket: BUCKET }, 'review-test');
  db = getFirestore(app);
  const auth = getAuth(app);
  await db.doc(`tenants/${TENANT}`).set({ ...stamps, name: 'Review Org', slug: TENANT, primaryColor: '#000000', isActive: true });
  await db.doc(`events/${EVENT}`).set({ ...stamps, name: 'Event', isActive: true, mapCenter: { lat: 52.5, lng: 13.4 }, mapZoom: 13, startDate: new Date(now.getTime() - 3_600_000), endDate: new Date(now.getTime() + 86_400_000) });
  await db.doc('tasks/review-photo').set({ ...stamps, eventId: EVENT, title: 'Photo', description: 'Photo', type: 'PHOTO', points: 20, requiresPhoto: true, requiresVideo: false, requiresText: false, isActive: true });
  organiser = (await signInWithClaims(auth, { staffTenantId: TENANT, staffRole: 'organiser' })).idToken;
  otherStaff = (await signInWithClaims(auth, { staffTenantId: 'foreign-org', staffRole: 'owner' })).idToken;
});

afterAll(async () => {
  await deleteApp(app);
});

describe('reviewSubmission', () => {
  it('reject takes the points back from team and leaderboard and reopens the task', async () => {
    const { teamId, submissionId } = await scoredTeam();
    const { body } = await review({ submissionId, decision: 'rejected', notes: 'Blurry' }, organiser);
    expect(body.result?.status).toBe('rejected');
    const { team, entry, submission } = await read(teamId, submissionId);
    expect(team.score).toBe(5);
    expect(team.completedTaskIds).toEqual(['other-task']);
    expect(entry).toMatchObject({ score: 5, tasksCompleted: 1 });
    expect(submission).toMatchObject({ status: 'rejected', pointsAwarded: 0, reviewNotes: 'Blurry' });
    expect(submission.reviewedBy).toBeTruthy();
    expect(submission.reviewedAt).toBeTruthy();
  });

  it('approve then reject leaves the score correct', async () => {
    const { teamId, submissionId } = await scoredTeam();
    await review({ submissionId, decision: 'approved' }, organiser);
    await review({ submissionId, decision: 'rejected' }, organiser);
    expect((await read(teamId, submissionId)).team.score).toBe(5);
  });

  it('a second reject or a double approve changes nothing', async () => {
    const { teamId, submissionId } = await scoredTeam();
    await review({ submissionId, decision: 'approved' }, organiser);
    await review({ submissionId, decision: 'approved' }, organiser);
    expect((await read(teamId, submissionId)).team.score).toBe(25);
    await review({ submissionId, decision: 'rejected' }, organiser);
    await review({ submissionId, decision: 'rejected' }, organiser);
    const { team, entry } = await read(teamId, submissionId);
    expect(team.score).toBe(5);
    expect(entry.tasksCompleted).toBe(1);
  });

  it('re-approving a rejected submission gives the task points back once', async () => {
    const { teamId, submissionId } = await scoredTeam();
    await review({ submissionId, decision: 'rejected' }, organiser);
    await review({ submissionId, decision: 'approved' }, organiser);
    const { team, entry, submission } = await read(teamId, submissionId);
    expect(team.score).toBe(25);
    expect(team.completedTaskIds).toContain('review-photo');
    expect(entry).toMatchObject({ score: 25, tasksCompleted: 2 });
    expect(submission).toMatchObject({ status: 'approved', pointsAwarded: 20 });
  });

  it('parallel reviews move the points once', async () => {
    const { teamId, submissionId } = await scoredTeam();
    await Promise.all([1, 2, 3].map(() => review({ submissionId, decision: 'rejected' }, organiser)));
    expect((await read(teamId, submissionId)).team.score).toBe(5);
  });

  it('staff of another tenant get permission denied and nothing changes', async () => {
    const { teamId, submissionId } = await scoredTeam();
    expect((await review({ submissionId, decision: 'rejected' }, otherStaff)).body.error?.status).toBe('PERMISSION_DENIED');
    expect((await read(teamId, submissionId)).team.score).toBe(25);
  });

  it('players and signed-out callers are refused', async () => {
    const { submissionId, teamId } = await scoredTeam();
    const player = (await signInWithClaims(getAuth(app), { teamId, tenantId: TENANT })).idToken;
    expect((await review({ submissionId, decision: 'approved' }, player)).body.error?.status).toBe('PERMISSION_DENIED');
    expect((await review({ submissionId, decision: 'approved' })).body.error?.status).toBe('UNAUTHENTICATED');
  });

  it('refuses unknown submissions and decisions', async () => {
    const { submissionId } = await scoredTeam();
    expect((await review({ submissionId: 'nope', decision: 'approved' }, organiser)).body.error?.status).toBe('NOT_FOUND');
    expect((await review({ submissionId, decision: 'maybe' }, organiser)).body.error?.status).toBe('INVALID_ARGUMENT');
    expect((await review({ submissionId, decision: 'rejected', notes: 'x'.repeat(501) }, organiser)).body.error?.status).toBe('INVALID_ARGUMENT');
  });

  it('a team can redo a rejected task with submitTask', async () => {
    const { teamId, submissionId } = await scoredTeam();
    await review({ submissionId, decision: 'rejected' }, organiser);
    const player = (await signInWithClaims(getAuth(app), { teamId, tenantId: TENANT })).idToken;
    await getStorage(app).bucket().file(`submissions/${TENANT}/${EVENT}/${teamId}/review-photo`).save(Buffer.from([0xff, 0xd8, 0xff]), { contentType: 'image/jpeg' });
    const { body } = await callFunction<{ outcome: string }>('submitTask', { taskId: 'review-photo' }, player);
    expect(body.result?.outcome).toBe('completed');
    const { team, submission } = await read(teamId, submissionId);
    expect(team.score).toBe(25);
    expect(submission).toMatchObject({ status: 'approved', pointsAwarded: 20 });
  });

  it('re-approving gives back what the submission first earned, not the task\'s current points', async () => {
    const { teamId, submissionId } = await scoredTeam();
    // A fuzzy quiz match earned 19 of 20; the task is then raised to 30
    await db.doc(`submissions/${submissionId}`).update({ pointsAwarded: 19 });
    await db.doc(`teams/${teamId}`).update({ score: 24 });
    await db.doc(`leaderboard/${EVENT}/entries/${teamId}`).update({ score: 24 });
    await db.doc('tasks/review-photo').update({ points: 30 });
    try {
      await review({ submissionId, decision: 'rejected' }, organiser);
      await review({ submissionId, decision: 'approved' }, organiser);
    } finally {
      await db.doc('tasks/review-photo').update({ points: 20 });
    }
    const { team, entry, submission } = await read(teamId, submissionId);
    expect(team.score).toBe(24);
    expect(entry.score).toBe(24);
    expect(submission).toMatchObject({ status: 'approved', pointsAwarded: 19 });
  });

  it('only reviews submissions submitTask made: a client-written pending doc moves no points', async () => {
    const { teamId } = await scoredTeam();
    const fake = { ...stamps, eventId: EVENT, taskId: 'review-photo', teamId, status: 'pending', submittedAt: now };
    await db.doc('submissions/fake-1').set({ ...fake, id: 'fake-1' });
    await db.doc(`submissions/${teamId}_other-task`).set({ ...fake, id: `${teamId}_other-task`, status: 'pending' });
    for (const id of ['fake-1', `${teamId}_other-task`]) {
      for (const decision of ['approved', 'rejected']) {
        expect((await review({ submissionId: id, decision }, organiser)).body.error?.status).toBe('FAILED_PRECONDITION');
      }
    }
    expect((await db.doc(`teams/${teamId}`).get()).get('score')).toBe(25);
    expect((await db.doc(`leaderboard/${EVENT}/entries/${teamId}`).get()).data()).toMatchObject({ score: 25, tasksCompleted: 2 });
  });
});

// #154: a redo must come with a new file, uploaded after the rejection
describe('redo after a rejection', () => {
  const upload = (teamId: string, bytes: number[]) =>
    getStorage(app).bucket().file(`submissions/${TENANT}/${EVENT}/${teamId}/review-photo`).save(Buffer.from(bytes), { contentType: 'image/jpeg' });

  it('refuses to approve the rejected file again when no new one was uploaded', async () => {
    const { teamId, submissionId } = await scoredTeam();
    await upload(teamId, [0xff, 0xd8, 0xff]);
    await review({ submissionId, decision: 'rejected', notes: 'Blurry' }, organiser);
    const player = (await signInWithClaims(getAuth(app), { teamId, tenantId: TENANT })).idToken;
    const { body } = await callFunction<{ outcome: string }>('submitTask', { taskId: 'review-photo' }, player);
    expect(body.error?.status).toBe('FAILED_PRECONDITION');
    const { team, submission } = await read(teamId, submissionId);
    expect(team.score).toBe(5);
    expect(submission).toMatchObject({ status: 'rejected', pointsAwarded: 0, reviewNotes: 'Blurry' });
  });

  it('reject, redo with a new photo, approve: the score is the sum of approved submissions', async () => {
    const { teamId, submissionId } = await scoredTeam();
    await upload(teamId, [0xff, 0xd8, 0xff]);
    await review({ submissionId, decision: 'rejected' }, organiser);
    await upload(teamId, [0xff, 0xd8, 0x01]);
    const player = (await signInWithClaims(getAuth(app), { teamId, tenantId: TENANT })).idToken;
    expect((await callFunction<{ outcome: string }>('submitTask', { taskId: 'review-photo' }, player)).body.result?.outcome).toBe('completed');
    await review({ submissionId, decision: 'approved' }, organiser);
    const { team, entry, submission } = await read(teamId, submissionId);
    // 20 for the photo plus 5 for the other task
    expect(team.score).toBe(25);
    expect(entry).toMatchObject({ score: 25, tasksCompleted: 2 });
    expect(submission).toMatchObject({ status: 'approved', pointsAwarded: 20 });
  });
});
