import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const MAX_SYNC_ROUNDS = 3;

/**
 * Sets the uid's team claims from the one-team record (joinAttempts) instead
 * of from what the caller saw. Claims can't be written in a transaction, so
 * join, leave and move all end here: whichever call writes last, the claims
 * match the record. Other claims (staff roles) are read fresh and kept.
 */
export async function syncTeamClaims(uid: string): Promise<void> {
  const db = getFirestore();
  const auth = getAuth();
  const attemptsRef = db.doc(`joinAttempts/${uid}`);
  let teamId = (await attemptsRef.get()).get('teamId') as string | undefined;
  for (let round = 0; round < MAX_SYNC_ROUNDS; round++) {
    const team = teamId ? (await db.doc(`teams/${teamId}`).get()).data() : undefined;
    const { teamId: _teamId, tenantId: _tenantId, eventId: _eventId, ...otherClaims } = (await auth.getUser(uid)).customClaims ?? {};
    await auth.setCustomUserClaims(
      uid,
      team ? { ...otherClaims, teamId, tenantId: team.tenantId, eventId: team.eventId } : otherClaims,
    );
    // A call that overlapped this one may have changed the record meanwhile
    const now = (await attemptsRef.get()).get('teamId') as string | undefined;
    if (now === teamId) return;
    teamId = now;
  }
}
