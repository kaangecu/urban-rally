"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.submitTask = void 0;
const firestore_1 = require("firebase-admin/firestore");
const storage_1 = require("firebase-admin/storage");
const https_1 = require("firebase-functions/v2/https");
const converters_1 = require("../../shared/converters");
const quizValidation_1 = require("../../shared/quizValidation");
const MAX_ANSWER_LENGTH = 200;
const isFiniteIn = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
function parseRequest(data) {
    const { taskId, answer, location } = (data ?? {});
    if (typeof taskId !== 'string' || !/^[\w-]{1,128}$/.test(taskId)) {
        throw new https_1.HttpsError('invalid-argument', 'Unknown task.');
    }
    if (answer !== undefined && (typeof answer !== 'string' || answer.length > MAX_ANSWER_LENGTH)) {
        throw new https_1.HttpsError('invalid-argument', `Answers are at most ${MAX_ANSWER_LENGTH} characters.`);
    }
    if (location !== undefined) {
        const { lat, lng, accuracy } = location;
        if (!isFiniteIn(lat, -90, 90) || !isFiniteIn(lng, -180, 180) || !isFiniteIn(accuracy, 0, 100_000)) {
            throw new https_1.HttpsError('invalid-argument', 'Your position could not be read.');
        }
        return { taskId, answer: answer?.trim(), location: { lat: lat, lng: lng, accuracy: accuracy } };
    }
    return { taskId, answer: answer?.trim() };
}
const toDate = (value) => (value instanceof firestore_1.Timestamp ? value.toDate() : value);
/**
 * Completes a task for the caller's team. The team comes from the joinTeam
 * claims, never from the request. Quiz answers are checked here against
 * tasks/{id}/private/answer; photos and videos must already be uploaded to the
 * team's storage path and count at once (an organiser can reject them later).
 * The position is stored as reported, with no radius check (decided 2026-10-24).
 * The submission id teamId_taskId makes a repeated or parallel submit award
 * the points once.
 */
exports.submitTask = (0, https_1.onCall)(async (request) => {
    if (!request.auth)
        throw new https_1.HttpsError('unauthenticated', 'Sign in first.');
    const { teamId, tenantId } = request.auth.token;
    if (typeof teamId !== 'string' || typeof tenantId !== 'string') {
        throw new https_1.HttpsError('permission-denied', 'Join a team first.');
    }
    const uid = request.auth.uid;
    const { taskId, answer, location } = parseRequest(request.data);
    const db = (0, firestore_1.getFirestore)();
    const [teamSnap, taskSnap] = await Promise.all([db.doc(`teams/${teamId}`).get(), db.doc(`tasks/${taskId}`).get()]);
    const team = teamSnap.data();
    const task = taskSnap.data();
    if (!team?.isActive || team.tenantId !== tenantId) {
        throw new https_1.HttpsError('failed-precondition', 'Your team is not active.');
    }
    const eventId = team.eventId;
    if (!task?.isActive || task.tenantId !== tenantId || task.eventId !== eventId) {
        throw new https_1.HttpsError('not-found', 'Unknown task.');
    }
    const now = new Date();
    const event = (await db.doc(`events/${eventId}`).get()).data();
    const opens = [toDate(event?.startDate), toDate(task.unlockAt)];
    const closes = [toDate(event?.endDate), toDate(task.expiresAt)];
    if (!event?.isActive || opens.some((date) => date && now < date) || closes.some((date) => date && now > date)) {
        throw new https_1.HttpsError('failed-precondition', 'This task is not open right now.');
    }
    let check = { isCorrect: true, isFuzzyMatch: false, pointsMultiplier: 1 };
    let mediaPath;
    if (task.type === 'QUIZ') {
        if (!answer)
            throw new https_1.HttpsError('invalid-argument', 'Enter an answer.');
        const key = (await db.doc(`tasks/${taskId}/private/answer`).get()).data();
        if (!key)
            throw new https_1.HttpsError('failed-precondition', 'This quiz has no answer set. Tell an organiser.');
        check = (0, quizValidation_1.checkQuizAnswer)(answer, { quizType: task.quizType, ...key });
    }
    else if (task.type === 'GPS') {
        if (!location)
            throw new https_1.HttpsError('invalid-argument', 'Your position is needed for this task.');
    }
    else {
        // Same path the client uploads to (storage.rules)
        mediaPath = `submissions/${tenantId}/${eventId}/${teamId}/${taskId}`;
        const [exists] = await (0, storage_1.getStorage)().bucket().file(mediaPath).exists();
        if (!exists)
            throw new https_1.HttpsError('failed-precondition', 'Upload your photo or video first.');
    }
    const submissionRef = db.doc(`submissions/${teamId}_${taskId}`);
    return db.runTransaction(async (tx) => {
        const existing = await tx.get(submissionRef);
        if (existing.exists) {
            return { outcome: 'already-done', pointsAwarded: existing.get('pointsAwarded') ?? 0, isFuzzyMatch: false };
        }
        if (!check.isCorrect)
            return { outcome: 'wrong', pointsAwarded: 0, isFuzzyMatch: false };
        const pointsAwarded = Math.floor(task.points * check.pointsMultiplier);
        const submission = {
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
        tx.create(submissionRef, converters_1.submissionConverter.toFirestore(submission));
        tx.update(teamSnap.ref, {
            score: firestore_1.FieldValue.increment(pointsAwarded),
            completedTaskIds: firestore_1.FieldValue.arrayUnion(taskId),
            updatedAt: now,
        });
        tx.set(db.doc(`leaderboard/${eventId}/entries/${teamId}`), {
            teamName: team.teamName ?? '',
            score: firestore_1.FieldValue.increment(pointsAwarded),
            tasksCompleted: firestore_1.FieldValue.increment(1),
            lastUpdated: now,
        }, { merge: true });
        return { outcome: 'completed', pointsAwarded, isFuzzyMatch: check.isFuzzyMatch };
    });
});
