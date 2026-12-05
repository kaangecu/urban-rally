import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { leaderboardEntry } from './leaderboard';
import { isDocId, requireAnyStaff, requireStaff } from './staff';

const MAX_NOTES_LENGTH = 500;

type Decision = 'approved' | 'rejected';

/**
 * F5 (#87). Photos and videos score at once (answer 3); an organiser can
 * reject one later, which takes its points back and reopens the task so the
 * team can submit again. Approving a rejected submission gives back the
 * points it first earned. Repeating a decision changes nothing, and the transaction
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
    const { tenantId, teamId, taskId, eventId, status, pointsAwarded, pointsEarned } = submission.data()!;
    requireStaff(request, tenantId);
    // Only submitTask's own documents (id teamId_taskId, already approved or
    // rejected) carry points. A pending doc a client wrote moves none.
    if (submission.id !== `${teamId}_${taskId}` || (status !== 'approved' && status !== 'rejected')) {
      throw new HttpsError('failed-precondition', 'This submission was not made through the game.');
    }

    const now = new Date();
    const review = { reviewedBy: request.auth!.uid, reviewedAt: now, updatedAt: now, ...(notes !== undefined && { reviewNotes: notes }) };
    if (status === decision) {
      tx.update(submissionRef, review);
      return { status: decision };
    }

    const frozen = (await tx.get(db.doc(`events/${eventId}`))).get('leaderboardFrozen') === true;
    const teamRef = db.doc(`teams/${teamId}`);
    const current = (await tx.get(teamRef)).data() ?? {};
    // Reject keeps what the submission earned in pointsEarned, so re-approving
    // gives back that amount (a fuzzy quiz match, or points changed since).
    let points: number;
    if (decision === 'rejected') {
      points = -(pointsAwarded ?? 0);
    } else if (typeof pointsEarned === 'number') {
      points = pointsEarned;
    } else {
      const task = await tx.get(db.doc(`tasks/${taskId}`));
      points = task.get('points') ?? 0;
    }
    const done = decision === 'approved' ? 1 : -1;
    tx.update(submissionRef, {
      ...review,
      status: decision,
      pointsAwarded: decision === 'approved' ? points : 0,
      ...(decision === 'rejected' && { pointsEarned: pointsAwarded ?? 0 }),
    });
    tx.update(teamRef, {
      score: FieldValue.increment(points),
      completedTaskIds: done > 0 ? FieldValue.arrayUnion(taskId) : FieldValue.arrayRemove(taskId),
      updatedAt: now,
    });
    if (!frozen) {
      const others = ((current.completedTaskIds ?? []) as string[]).filter((id) => id !== taskId);
      const after = { ...current, score: (current.score ?? 0) + points, completedTaskIds: done > 0 ? [...others, taskId] : others };
      tx.set(db.doc(`leaderboard/${eventId}/entries/${teamId}`), leaderboardEntry(after, now));
    }
    return { status: decision };
  });
});
