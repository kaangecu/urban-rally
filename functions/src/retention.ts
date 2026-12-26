import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { membershipsOf } from './members';

// I3 (#100), answer 11: media 30 days and member data 90 days after the event
// ends. Team names, scores and the leaderboard stay: they hold no personal data.
const DAY = 86_400_000;
export const MEDIA_DAYS = 30;
export const MEMBER_DATA_DAYS = 90;
/** Longer than the 30-day Firestore backups (docs/ops/backups.md) */
const DELETION_LOG_DAYS = 45;

const PERSONAL_SUBMISSION_FIELDS = { submittedBy: FieldValue.delete(), submittedLocation: FieldValue.delete() };

const toDate = (value: unknown) => (value instanceof Timestamp ? value.toDate() : undefined);

/** True when the uid is also on a team outside `teamIds` whose event's member data must still be kept. */
async function stillPlaysElsewhere(db: Firestore, uid: string, teamIds: Set<string>, memberCutoff: Date) {
  const others = (await membershipsOf(db, uid)).filter((member) => !teamIds.has(member.teamRef.id));
  if (others.length === 0) return false;
  const teams = await db.getAll(...others.map((member) => member.teamRef));
  const eventIds = [...new Set(teams.filter((team) => team.exists).map((team) => team.get('eventId') as string))];
  if (eventIds.length === 0) return false;
  const events = await db.getAll(...eventIds.map((id) => db.doc(`events/${id}`)));
  return events.some((event) => {
    const endDate = toDate(event.get('endDate'));
    return event.exists && (!endDate || endDate >= memberCutoff);
  });
}

/**
 * Removes the accounts of an event's players, a thousand at a time. A staff
 * account loses only its player claims. An account whose claims point to a
 * team outside this event, or that is still on a team at an event that
 * hasn't reached its own cutoff, is left alone. Throws when Auth reports a
 * failed delete, so the event isn't stamped as done.
 */
async function removeAccounts(db: Firestore, uids: string[], teamIds: Set<string>, memberCutoff: Date) {
  const auth = getAuth();
  const toDelete: string[] = [];
  for (let start = 0; start < uids.length; start += 100) {
    const { users } = await auth.getUsers(uids.slice(start, start + 100).map((uid) => ({ uid })));
    for (const user of users) {
      const { teamId, tenantId: _tenant, eventId: _event, ...rest } = user.customClaims ?? {};
      if (typeof teamId === 'string' && !teamIds.has(teamId)) continue;
      if (await stillPlaysElsewhere(db, user.uid, teamIds, memberCutoff)) continue;
      if (rest.staffRole) await auth.setCustomUserClaims(user.uid, rest);
      else toDelete.push(user.uid);
    }
  }
  for (let start = 0; start < toDelete.length; start += 1000) {
    const { errors } = await auth.deleteUsers(toDelete.slice(start, start + 1000));
    if (errors.length > 0) throw new Error(`Could not delete ${errors.length} accounts: ${errors[0].error.message}`);
  }
}

/**
 * deleteMyData and its replay: the caller's own account, or only their
 * player claims if they are staff. The replay (`keepStaff`) leaves staff
 * accounts alone, since a staff member may have joined a team again since.
 */
async function removeAccount(uid: string, keepStaff = false) {
  const auth = getAuth();
  const user = await auth.getUser(uid).catch((error: { code?: string }) => {
    if (error.code === 'auth/user-not-found') return null;
    throw error;
  });
  if (!user) return;
  const { teamId: _team, tenantId: _tenant, eventId: _event, ...rest } = user.customClaims ?? {};
  if (rest.staffRole) {
    if (!keepStaff) await auth.setCustomUserClaims(uid, rest);
  } else {
    await auth.deleteUser(uid);
  }
}

async function updateAll(db: Firestore, docs: FirebaseFirestore.QueryDocumentSnapshot[], data: FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData>) {
  for (let start = 0; start < docs.length; start += 400) {
    const batch = db.batch();
    for (const doc of docs.slice(start, start + 400)) batch.update(doc.ref, data);
    await batch.commit();
  }
}

async function deleteMedia(db: Firestore, eventId: string, tenantId: string, now: Date) {
  const bucket = getStorage().bucket();
  await bucket.deleteFiles({ prefix: `submissions/${tenantId}/${eventId}/` });
  await bucket.deleteFiles({ prefix: `uploads/${tenantId}/${eventId}/` });
  const withMedia = await db.collection('submissions').where('eventId', '==', eventId).get();
  await updateAll(db, withMedia.docs.filter((doc) => doc.get('mediaPath')), { mediaPath: FieldValue.delete(), updatedAt: now });
}

async function deleteMemberData(db: Firestore, eventId: string, now: Date) {
  const memberCutoff = new Date(now.getTime() - MEMBER_DATA_DAYS * DAY);
  const teams = await db.collection('teams').where('eventId', '==', eventId).get();
  const teamIds = new Set(teams.docs.map((team) => team.id));
  const members = (await Promise.all(teams.docs.map((team) => team.ref.collection('members').get()))).flatMap((snap) => snap.docs);
  const uids = members.map((member) => member.id);

  // Accounts first: the member docs are the only list of the event's uids,
  // so a run that stops after this step still finds them on the retry
  await removeAccounts(db, uids, teamIds, memberCutoff);

  // A one-team record that now points to a later event's team stays
  const records = [];
  for (let start = 0; start < uids.length; start += 400) {
    records.push(...(await db.getAll(...uids.slice(start, start + 400).map((uid) => db.doc(`joinAttempts/${uid}`)))));
  }
  const refs = [
    ...members.map((member) => member.ref),
    ...records.filter((record) => record.exists && !(record.get('teamId') && !teamIds.has(record.get('teamId')))).map((record) => record.ref),
  ];
  for (let start = 0; start < refs.length; start += 400) {
    const batch = db.batch();
    for (const ref of refs.slice(start, start + 400)) batch.delete(ref);
    await batch.commit();
  }

  const submissions = await db.collection('submissions').where('eventId', '==', eventId).get();
  await updateAll(db, submissions.docs, { ...PERSONAL_SUBMISSION_FIELDS, updatedAt: now });
}

/** Wrong-code records of players who never joined a team, after a day. */
async function deleteStaleJoinAttempts(db: Firestore, now: Date) {
  const stale = await db.collection('joinAttempts').where('windowStart', '<', now.getTime() - DAY).get();
  const refs = stale.docs.filter((doc) => !doc.get('teamId')).map((doc) => doc.ref);
  for (let start = 0; start < refs.length; start += 400) {
    const batch = db.batch();
    for (const ref of refs.slice(start, start + 400)) batch.delete(ref);
    await batch.commit();
  }
}

/** One retention pass. Takes the clock so tests can move it. Safe to run again. */
export async function runRetention(now: Date): Promise<void> {
  const db = getFirestore();
  const mediaCutoff = new Date(now.getTime() - MEDIA_DAYS * DAY);
  const memberCutoff = new Date(now.getTime() - MEMBER_DATA_DAYS * DAY);
  const ended = await db.collection('events').where('endDate', '<', mediaCutoff).get();

  for (const event of ended.docs) {
    const endDate: Date = event.get('endDate').toDate();
    // Each step records the end it was done for: if staff move the end
    // later and the event is played again, the new data goes too
    if (event.get('mediaDeletedFor') !== endDate.getTime()) {
      await deleteMedia(db, event.id, event.get('tenantId'), now);
      await event.ref.update({ mediaDeletedAt: now, mediaDeletedFor: endDate.getTime() });
    }
    if (endDate < memberCutoff && event.get('memberDataDeletedFor') !== endDate.getTime()) {
      await deleteMemberData(db, event.id, now);
      await event.ref.update({ memberDataDeletedAt: now, memberDataDeletedFor: endDate.getTime() });
    }
  }
  await deleteStaleJoinAttempts(db, now);
  await replayDeletions(db, now);
}

// 9 minutes is the most a scheduled function may run. Every step is safe to
// repeat, so a retry after a timeout picks up where the run stopped.
export const retention = onSchedule({ schedule: 'every day 03:00', timeZone: 'Europe/Berlin', timeoutSeconds: 540, retryCount: 2 }, async () => {
  await runRetention(new Date());
});

/**
 * Staff may delete an event (firestore.rules). The nightly run finds its
 * work through event docs, so a deleted event's media and member data go
 * at once instead.
 */
export const retentionOnEventDelete = onDocumentDeleted({ document: 'events/{eventId}', timeoutSeconds: 540 }, async (change) => {
  const tenantId = change.data?.get('tenantId') as string | undefined;
  if (!tenantId) return;
  const db = getFirestore();
  const now = new Date();
  await deleteMedia(db, change.params.eventId, tenantId, now);
  await deleteMemberData(db, change.params.eventId, now);
});

/**
 * A player deletes their own data from the menu: member records, one-team
 * record, their name on submissions and their account. The team keeps its
 * points and photos, which belong to the whole team.
 */
export const deleteMyData = onCall<unknown, Promise<{ ok: true }>>(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const uid = request.auth.uid;
  const teamId = typeof request.auth.token.teamId === 'string' ? request.auth.token.teamId : null;
  const db = getFirestore();
  const now = new Date();

  // The uid and team only, no personal data: lets the nightly run delete
  // the data again if a backup from before today is restored (H6)
  await db.doc(`deletions/${uid}`).set({ teamId, deletedAt: now });
  await deletePlayerData(db, uid, now);
  await removeAccount(uid);
  return { ok: true };
});

/**
 * Member records at every team, the one-team record and the player's name on
 * submissions. With `before` (the replay), data the uid created after that
 * time stays: a staff member may have joined a team again since.
 */
async function deletePlayerData(db: Firestore, uid: string, now: Date, before?: Date) {
  const memberships = await membershipsOf(db, uid);
  const newer = (date: Date | undefined) => before !== undefined && date !== undefined && date > before;
  for (const member of memberships.filter((m) => !newer(m.joinedAt))) {
    await db.runTransaction(async (tx) => {
      const [doc, team] = await tx.getAll(member.ref, member.teamRef);
      if (!doc.exists) return;
      tx.delete(member.ref);
      // A restore can bring back a member doc without its team
      if (team.exists && (team.get('memberCount') ?? 0) > 0) {
        tx.update(member.teamRef, { memberCount: FieldValue.increment(-1), updatedAt: now });
      }
    });
  }
  if (!memberships.some((m) => newer(m.joinedAt))) await db.doc(`joinAttempts/${uid}`).delete();
  const submissions = await db.collection('submissions').where('submittedBy', '==', uid).get();
  await updateAll(db, submissions.docs.filter((doc) => !newer(toDate(doc.get('submittedAt')))), { ...PERSONAL_SUBMISSION_FIELDS, updatedAt: now });
}

/**
 * Applies every self-deletion again, so data a restore brought back goes
 * again, and finishes an account delete that failed. Records are kept
 * longer than the 30-day Firestore backups, then dropped. One record that
 * fails is logged and tried again the next night, without stopping the rest.
 */
async function replayDeletions(db: Firestore, now: Date) {
  const records = await db.collection('deletions').get();
  for (const record of records.docs) {
    const deletedAt: Date = record.get('deletedAt').toDate();
    try {
      if (now.getTime() - deletedAt.getTime() > DELETION_LOG_DAYS * DAY) {
        await record.ref.delete();
      } else {
        await deletePlayerData(db, record.id, now, deletedAt);
        await removeAccount(record.id, true);
      }
    } catch (error) {
      console.error(`[retention] Could not replay the deletion of ${record.id}`, error);
    }
  }
}
