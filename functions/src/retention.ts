import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

// I3 (#100), answer 11: media 30 days and member data 90 days after the event
// ends. Team names, scores and the leaderboard stay: they hold no personal data.
const DAY = 86_400_000;
export const MEDIA_DAYS = 30;
export const MEMBER_DATA_DAYS = 90;

const PERSONAL_SUBMISSION_FIELDS = { submittedBy: FieldValue.delete(), submittedLocation: FieldValue.delete() };

/** Removes a player's account, or only their player claims if they are also staff. */
async function removeAccount(uid: string) {
  const auth = getAuth();
  const user = await auth.getUser(uid).catch(() => null);
  if (!user) return;
  const { teamId: _team, tenantId: _tenant, ...rest } = user.customClaims ?? {};
  if (rest.staffRole) await auth.setCustomUserClaims(uid, rest);
  else await auth.deleteUser(uid);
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
  const teams = await db.collection('teams').where('eventId', '==', eventId).get();
  for (const team of teams.docs) {
    const members = await team.ref.collection('members').get();
    for (const member of members.docs) {
      await member.ref.delete();
      await db.doc(`joinAttempts/${member.id}`).delete();
      await removeAccount(member.id);
    }
  }
  const submissions = await db.collection('submissions').where('eventId', '==', eventId).get();
  await updateAll(db, submissions.docs, { ...PERSONAL_SUBMISSION_FIELDS, updatedAt: now });
}

/** One retention pass. Takes the clock so tests can move it. Safe to run again. */
export async function runRetention(now: Date): Promise<void> {
  const db = getFirestore();
  const mediaCutoff = new Date(now.getTime() - MEDIA_DAYS * DAY);
  const memberCutoff = new Date(now.getTime() - MEMBER_DATA_DAYS * DAY);
  const ended = await db.collection('events').where('endDate', '<', mediaCutoff).get();

  for (const event of ended.docs) {
    const endDate: Date = event.get('endDate').toDate();
    if (!event.get('mediaDeletedAt')) {
      await deleteMedia(db, event.id, event.get('tenantId'), now);
      await event.ref.update({ mediaDeletedAt: now });
    }
    if (endDate < memberCutoff && !event.get('memberDataDeletedAt')) {
      await deleteMemberData(db, event.id, now);
      await event.ref.update({ memberDataDeletedAt: now });
    }
  }
}

export const retention = onSchedule({ schedule: 'every day 03:00', timeZone: 'Europe/Berlin' }, async () => {
  await runRetention(new Date());
});

/**
 * A player deletes their own data from the menu: member record, one-team
 * record, their name on submissions and their account. The team keeps its
 * points and photos, which belong to the whole team.
 */
export const deleteMyData = onCall<unknown, Promise<{ ok: true }>>(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const uid = request.auth.uid;
  const teamId = request.auth.token.teamId;
  const db = getFirestore();
  const now = new Date();

  if (typeof teamId === 'string') {
    const memberRef = db.doc(`teams/${teamId}/members/${uid}`);
    await db.runTransaction(async (tx) => {
      if (!(await tx.get(memberRef)).exists) return;
      tx.delete(memberRef);
      tx.update(db.doc(`teams/${teamId}`), { memberCount: FieldValue.increment(-1), updatedAt: now });
    });
  }
  await db.doc(`joinAttempts/${uid}`).delete();
  const submissions = await db.collection('submissions').where('submittedBy', '==', uid).get();
  await updateAll(db, submissions.docs, { ...PERSONAL_SUBMISSION_FIELDS, updatedAt: now });
  await removeAccount(uid);
  return { ok: true };
});
