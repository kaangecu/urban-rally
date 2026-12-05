import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { isDocId, requireAnyStaff, requireStaff } from './staff';

const MAX_NOTES_LENGTH = 500;

type Decision = 'approved' | 'rejected';

/**
 * F5 (#87). Photos and videos score at once (answer 3); an organiser can
 * reject one later, which takes its points back and reopens the task so the
 * team can submit again. Approving a rejected submission gives the task's
 * points back. Repeating a decision changes nothing, and the transaction
 * makes parallel reviews move the points once.
 */
export const reviewSubmission = onCall<unknown, Promise<{ status: Decision }>>(async (request) => {
  requireAnyStaff(request);
  const { submissionId, decision, notes } = (request.data ?? {}) as Record<string, unknown>;
  if (!isDocId(submissionId)) throw new HttpsError('invalid-argument', 'Unknown submission.');
  if (decision !== 'approved' && decision !== 'rejected') {
    throw new HttpsError('invalid-argument', 'Approve or reject.');
  }
  if (notes !== undefined && (typeof notes !== 'string' || notes.length > MAX_NOTES_LENGTH)) {
    throw new HttpsError('invalid-argument', `Notes are at most ${MAX_NOTES_LENGTH} characters.`);
  }

  const db = getFirestore();
  const submissionRef = db.doc(`submissions/${submissionId}`);
  return db.runTransaction(async (tx) => {
    const submission = await tx.get(submissionRef);
    if (!submission.exists) throw new HttpsError('not-found', 'Unknown submission.');
    const { tenantId, teamId, taskId, eventId, status, pointsAwarded } = submission.data()!;
    requireStaff(request, tenantId);

    const now = new Date();
    const review = { reviewedBy: request.auth!.uid, reviewedAt: now, updatedAt: now, ...(notes !== undefined && { reviewNotes: notes }) };
    if (status === decision) {
      tx.update(submissionRef, review);
      return { status: decision };
    }

    const frozen = (await tx.get(db.doc(`events/${eventId}`))).get('leaderboardFrozen') === true;
    let points: number;
    if (decision === 'rejected') {
      points = -(pointsAwarded ?? 0);
    } else {
      const task = await tx.get(db.doc(`tasks/${taskId}`));
      points = task.get('points') ?? 0;
    }
    const done = decision === 'approved' ? 1 : -1;
    tx.update(submissionRef, { ...review, status: decision, pointsAwarded: decision === 'approved' ? points : 0 });
    tx.update(db.doc(`teams/${teamId}`), {
      score: FieldValue.increment(points),
      completedTaskIds: done > 0 ? FieldValue.arrayUnion(taskId) : FieldValue.arrayRemove(taskId),
      updatedAt: now,
    });
    if (!frozen) tx.set(
      db.doc(`leaderboard/${eventId}/entries/${teamId}`),
      { score: FieldValue.increment(points), tasksCompleted: FieldValue.increment(done), lastUpdated: now },
      { merge: true },
    );
    return { status: decision };
  });
});
