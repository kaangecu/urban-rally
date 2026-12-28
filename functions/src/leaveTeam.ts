import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { syncTeamClaims } from './claims';

export interface LeaveTeamResult {
  left: boolean;
}

/**
 * Takes the caller off their team and frees the slot. The app calls it when
 * an anonymous player logs out: that account can never sign in again, so
 * without this every logout would keep a seat on the team. The team keeps
 * its score and submissions.
 */
export const leaveTeam = onCall<unknown, Promise<LeaveTeamResult>>(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in first.');
  }
  const uid = request.auth.uid;
  const db = getFirestore();
  const attemptsRef = db.doc(`joinAttempts/${uid}`);
  const claimTeamId = (await getAuth().getUser(uid)).customClaims?.teamId as string | undefined;

  const left = await db.runTransaction(async (tx) => {
    const teamId = ((await tx.get(attemptsRef)).get('teamId') ?? claimTeamId) as string | undefined;
    if (!teamId) return false;
    const teamRef = db.doc(`teams/${teamId}`);
    const memberRef = teamRef.collection('members').doc(uid);
    const [team, member] = await Promise.all([tx.get(teamRef), tx.get(memberRef)]);
    if (member.exists) {
      tx.delete(memberRef);
      if (team.exists && (team.get('memberCount') ?? 0) > 0) {
        tx.update(teamRef, { memberCount: FieldValue.increment(-1), updatedAt: new Date() });
      }
    }
    // leftTeamId tells submitTask that a token still naming this team is stale (#147)
    tx.set(attemptsRef, { teamId: FieldValue.delete(), leftTeamId: teamId }, { merge: true });
    return member.exists;
  });

  await syncTeamClaims(uid);
  return { left };
});
