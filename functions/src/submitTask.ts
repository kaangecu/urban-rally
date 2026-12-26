import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { submissionConverter } from '../../shared/converters';
import { checkQuizAnswer, type QuizCheck } from '../../shared/quizValidation';
import { closedReason } from './eventWindow';
import { leaderboardEntry } from './leaderboard';
import { rushMinInstances } from './options';
import type { QuizAnswer, Task, TaskSubmission } from '../../shared/schema';

const MAX_ANSWER_LENGTH = 200;
// Wrong quiz answers per team and task (blocking question 3). Without a
// limit a team could try every multiple-choice option.
export const MAX_QUIZ_TRIES = 3;

interface Location {
  lat: number;
  lng: number;
  accuracy: number;
}

interface SubmitTaskRequest {
  taskId: string;
  answer?: string;
  location?: Location;
}

export interface SubmitTaskResult {
  outcome: 'completed' | 'already-done' | 'wrong';
  pointsAwarded: number;
  isFuzzyMatch: boolean;
  /** Quiz tries left after a wrong answer */
  attemptsLeft?: number;
}

const isFiniteIn = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

function parseRequest(data: unknown): SubmitTaskRequest {
  const { taskId, answer, location } = (data ?? {}) as Partial<Record<keyof SubmitTaskRequest, unknown>>;
  if (typeof taskId !== 'string' || !/^[\w-]{1,128}$/.test(taskId)) {
    throw new HttpsError('invalid-argument', 'Unknown task.');
  }
  if (answer !== undefined && (typeof answer !== 'string' || answer.length > MAX_ANSWER_LENGTH)) {
    throw new HttpsError('invalid-argument', `Answers are at most ${MAX_ANSWER_LENGTH} characters.`);
  }
  if (location !== undefined) {
    const { lat, lng, accuracy } = location as Partial<Location>;
    if (!isFiniteIn(lat, -90, 90) || !isFiniteIn(lng, -180, 180) || !isFiniteIn(accuracy, 0, 100_000)) {
      throw new HttpsError('invalid-argument', 'Your position could not be read.');
    }
    return { taskId, answer: answer?.trim(), location: { lat: lat!, lng: lng!, accuracy: accuracy! } };
  }
  return { taskId, answer: answer?.trim() };
}

function refuseIfClosed(event: Parameters<typeof closedReason>[0], task: Parameters<typeof closedReason>[1], now: Date) {
  const reason = closedReason(event, task, now);
  if (reason === 'paused') throw new HttpsError('failed-precondition', 'The event is paused. Wait for the organisers.');
  if (reason === 'closed') throw new HttpsError('failed-precondition', 'This task is not open right now.');
}

/**
 * Completes a task for the caller's team. The team comes from the joinTeam
 * claims, never from the request. Quiz answers are checked here against
 * tasks/{id}/private/answer; photos and videos must already be uploaded to the
 * team's storage path and count at once (an organiser can reject them later).
 * The position is stored as reported, with no radius check (decided 2026-10-24).
 * The submission id teamId_taskId makes a repeated or parallel submit award
 * the points once.
 */
export const submitTask = onCall<unknown, Promise<SubmitTaskResult>>({ minInstances: rushMinInstances }, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { teamId, tenantId } = request.auth.token as { teamId?: string; tenantId?: string };
  if (typeof teamId !== 'string' || typeof tenantId !== 'string') {
    throw new HttpsError('permission-denied', 'Join a team first.');
  }
  const uid = request.auth.uid;
  const { taskId, answer, location } = parseRequest(request.data);
  const db = getFirestore();

  const [teamSnap, taskSnap] = await Promise.all([db.doc(`teams/${teamId}`).get(), db.doc(`tasks/${taskId}`).get()]);
  const team = teamSnap.data();
  const task = taskSnap.data() as Omit<Task, 'id'> | undefined;
  if (!team?.isActive || team.tenantId !== tenantId) {
    throw new HttpsError('failed-precondition', 'Your team is not active.');
  }
  const eventId = team.eventId as string;
  if (!task?.isActive || task.tenantId !== tenantId || task.eventId !== eventId) {
    throw new HttpsError('not-found', 'Unknown task.');
  }

  // Same path the client uploads to (storage.rules)
  const mediaPath = task.type === 'QUIZ' || task.type === 'GPS' ? undefined : `submissions/${tenantId}/${eventId}/${teamId}/${taskId}`;
  if (task.type === 'QUIZ' && !answer) throw new HttpsError('invalid-argument', 'Enter an answer.');
  if (task.type === 'GPS' && !location) throw new HttpsError('invalid-argument', 'Your position is needed for this task.');

  // The event and the answer key or upload are read in one round trip
  const [eventSnap, keySnap, mediaType] = await Promise.all([
    db.doc(`events/${eventId}`).get(),
    task.type === 'QUIZ' ? db.doc(`tasks/${taskId}/private/answer`).get() : undefined,
    // The upload's content type, or null when nothing is there yet
    mediaPath
      ? getStorage().bucket().file(mediaPath).getMetadata().then(
          ([metadata]) => metadata.contentType ?? '',
          (error: { code?: number }) => {
            if (error.code === 404) return null;
            throw error;
          },
        )
      : undefined,
  ]);

  const now = new Date();
  refuseIfClosed(eventSnap.data(), task, now);

  let check: QuizCheck = { isCorrect: true, isFuzzyMatch: false, pointsMultiplier: 1 };
  if (task.type === 'QUIZ') {
    const key = keySnap?.data() as QuizAnswer | undefined;
    if (!key) throw new HttpsError('failed-precondition', 'This quiz has no answer set. Tell an organiser.');
    check = checkQuizAnswer(answer!, { quizType: task.quizType, ...key });
  } else if (mediaPath && mediaType === null) {
    throw new HttpsError('failed-precondition', 'Upload your photo or video first.');
  } else if (mediaPath && !mediaType?.startsWith(task.type === 'VIDEO' ? 'video/' : 'image/')) {
    // Storage accepts an image or a video at this path, so the type is checked here
    throw new HttpsError('failed-precondition', task.type === 'VIDEO' ? 'This task needs a video.' : 'This task needs a photo.');
  }

  const submissionRef = db.doc(`submissions/${teamId}_${taskId}`);
  const triesRef = db.doc(`quizAttempts/${teamId}_${taskId}`);
  return db.runTransaction(async (tx): Promise<SubmitTaskResult> => {
    const [eventNow, joined, existing, tries] = await Promise.all([
      tx.get(db.doc(`events/${eventId}`)),
      tx.get(db.doc(`joinAttempts/${uid}`)),
      tx.get(submissionRef),
      task.type === 'QUIZ' ? tx.get(triesRef) : undefined,
    ]);
    // The teamId claim lives until the token refreshes (up to an hour). After
    // moveMember the one-team record points elsewhere, so a token from before
    // the move can't score for the old team. No record means an account
    // made outside joinTeam (seed data), which keeps its claim.
    // A pause or end that landed after the check above still refuses (F6)
    refuseIfClosed(eventNow.data(), task, now);
    const joinedTeamId = joined.get('teamId') as string | undefined;
    if (joinedTeamId && joinedTeamId !== teamId) {
      throw new HttpsError('permission-denied', 'You were moved to another team. Reopen the app to continue.');
    }
    // A rejected submission (F5) reopens the task, so it can be done again
    if (existing.exists && existing.get('status') !== 'rejected') {
      return { outcome: 'already-done', pointsAwarded: existing.get('pointsAwarded') ?? 0, isFuzzyMatch: false };
    }
    const wrongSoFar = (tries?.get('wrong') as number | undefined) ?? 0;
    if (wrongSoFar >= MAX_QUIZ_TRIES) {
      throw new HttpsError('resource-exhausted', 'No tries left for this quiz.');
    }
    if (!check.isCorrect) {
      tx.set(triesRef, { tenantId, eventId, teamId, taskId, wrong: wrongSoFar + 1, updatedAt: now });
      return { outcome: 'wrong', pointsAwarded: 0, isFuzzyMatch: false, attemptsLeft: MAX_QUIZ_TRIES - wrongSoFar - 1 };
    }
    // Read in the transaction, so a freeze (F6) can't land between check and write
    const frozen = eventNow.get('leaderboardFrozen') === true;
    const current = (await tx.get(teamSnap.ref)).data() ?? {};

    const pointsAwarded = Math.floor(task.points * check.pointsMultiplier);
    const submission: TaskSubmission = {
      id: submissionRef.id,
      tenantId,
      eventId,
      taskId,
      teamId,
      submittedBy: uid,
      textResponse: task.type === 'QUIZ' ? answer : undefined,
      mediaPath,
      submittedLocation: location,
      status: 'approved',
      pointsAwarded,
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    tx.set(submissionRef, submissionConverter.toFirestore(submission));
    tx.update(teamSnap.ref, {
      score: FieldValue.increment(pointsAwarded),
      completedTaskIds: FieldValue.arrayUnion(taskId),
      updatedAt: now,
    });
    // A frozen board stays as it was; unfreezing rebuilds it from the teams
    if (!frozen) {
      const completedTaskIds = [...new Set([...(current.completedTaskIds ?? []), taskId])];
      const after = { ...current, score: (current.score ?? 0) + pointsAwarded, completedTaskIds };
      tx.set(db.doc(`leaderboard/${eventId}/entries/${teamId}`), leaderboardEntry(after, now));
    }
    return { outcome: 'completed', pointsAwarded, isFuzzyMatch: check.isFuzzyMatch };
  });
});
