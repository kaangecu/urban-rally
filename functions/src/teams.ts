import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { teamConverter } from '../../shared/converters';
import { generateJoinCode } from '../../shared/joinCode';
import type { Event, Team } from '../../shared/schema';
import { syncTeamClaims } from './claims';
import { isDocId, requireAnyStaff, requireStaff } from './staff';

// F4 (#86). Codes and membership are server-only (firestore.rules), so staff
// change them through these callables.
const MAX_TEAMS_PER_CALL = 200;
const MAX_NAME_LENGTH = 50;
const DEFAULT_MAX_TEAM_SIZE = 6;

/** A random code no team uses yet. A clash is about 1 in 10^12 per team. */
async function unusedCode(db: Firestore, taken: Set<string>): Promise<string> {
  for (;;) {
    const code = generateJoinCode();
    if (taken.has(code)) continue;
    const clash = await db.collection('teams').where('accessCode', '==', code).limit(1).get();
    if (clash.empty) {
      taken.add(code);
      return code;
    }
  }
}

export interface CreatedTeam {
  id: string;
  teamName: string;
  accessCode: string;
}

/** Creates one team per name in an event of the caller's tenant. */
export const createTeams = onCall<unknown, Promise<{ teams: CreatedTeam[] }>>(async (request) => {
  requireAnyStaff(request);
  const { eventId, names } = (request.data ?? {}) as { eventId?: unknown; names?: unknown };
  if (!isDocId(eventId)) throw new HttpsError('invalid-argument', 'Unknown event.');
  const trimmed = Array.isArray(names) ? names.map((name) => (typeof name === 'string' ? name.trim() : '')) : [];
  if (trimmed.length === 0 || trimmed.length > MAX_TEAMS_PER_CALL) {
    throw new HttpsError('invalid-argument', `Create 1 to ${MAX_TEAMS_PER_CALL} teams at a time.`);
  }
  if (trimmed.some((name) => !name || name.length > MAX_NAME_LENGTH)) {
    throw new HttpsError('invalid-argument', `Each team name needs 1 to ${MAX_NAME_LENGTH} characters.`);
  }

  const db = getFirestore();
  const event = (await db.doc(`events/${eventId}`).get()).data() as Omit<Event, 'id'> | undefined;
  if (!event) throw new HttpsError('not-found', 'Unknown event.');
  requireStaff(request, event.tenantId);
  if (event.maxTeams !== undefined) {
    const existing = (await db.collection('teams').where('eventId', '==', eventId).count().get()).data().count;
    if (existing + trimmed.length > event.maxTeams) {
      throw new HttpsError('failed-precondition', `This event allows ${event.maxTeams} teams and has ${existing}.`);
    }
  }

  const taken = new Set<string>();
  const now = new Date();
  const batch = db.batch();
  const teams: CreatedTeam[] = [];
  for (const teamName of trimmed) {
    const ref = db.collection('teams').doc();
    const accessCode = await unusedCode(db, taken);
    const team: Team = {
      id: ref.id, tenantId: event.tenantId, eventId, accessCode, teamName,
      memberCount: 0, score: 0, completedTaskIds: [], isActive: true, createdAt: now, updatedAt: now,
    };
    batch.create(ref, teamConverter.toFirestore(team));
    teams.push({ id: ref.id, teamName, accessCode });
  }
  await batch.commit();
  return { teams };
});

/** Gives a team a new code. The old code stops working at once. */
export const regenerateTeamCode = onCall<unknown, Promise<{ accessCode: string }>>(async (request) => {
  requireAnyStaff(request);
  const { teamId } = (request.data ?? {}) as { teamId?: unknown };
  if (!isDocId(teamId)) throw new HttpsError('invalid-argument', 'Unknown team.');
  const db = getFirestore();
  const teamRef = db.doc(`teams/${teamId}`);
  const team = (await teamRef.get()).data();
  if (!team) throw new HttpsError('not-found', 'Unknown team.');
  requireStaff(request, team.tenantId);

  const accessCode = await unusedCode(db, new Set([team.accessCode]));
  await teamRef.update({ accessCode, updatedAt: new Date() });
  return { accessCode };
});

/**
 * Moves a player to another team of the same event (decision 6: only
 * organisers move players). Points stay with the team they were earned for.
 * The player's token picks up the new team on its next refresh; sessions are
 * not revoked, because an anonymous player can't sign in again.
 */
export const moveMember = onCall<unknown, Promise<{ teamId: string }>>(async (request) => {
  requireAnyStaff(request);
  const { uid, fromTeamId, toTeamId } = (request.data ?? {}) as Record<string, unknown>;
  if (!isDocId(uid) || !isDocId(fromTeamId) || !isDocId(toTeamId) || fromTeamId === toTeamId) {
    throw new HttpsError('invalid-argument', 'Pick a player and another team.');
  }
  const db = getFirestore();
  const fromRef = db.doc(`teams/${fromTeamId}`);
  const toRef = db.doc(`teams/${toTeamId}`);
  // Checked before the move, so a missing account saves nothing
  await getAuth().getUser(uid).catch(() => {
    throw new HttpsError('not-found', 'This player has no account any more.');
  });

  await db.runTransaction(async (tx) => {
    const [from, to] = await Promise.all([tx.get(fromRef), tx.get(toRef)]);
    if (!from.exists || !to.exists) throw new HttpsError('not-found', 'Unknown team.');
    requireStaff(request, from.get('tenantId'));
    requireStaff(request, to.get('tenantId'));
    if (!to.get('isActive')) throw new HttpsError('failed-precondition', 'That team is switched off.');
    if (from.get('eventId') !== to.get('eventId')) {
      throw new HttpsError('failed-precondition', 'Players can only move within one event.');
    }
    const member = await tx.get(fromRef.collection('members').doc(uid));
    if (!member.exists) throw new HttpsError('not-found', 'This player is not on that team.');
    const event = (await tx.get(db.doc(`events/${to.get('eventId')}`))).data();
    if ((to.get('memberCount') ?? 0) >= (event?.maxTeamSize ?? DEFAULT_MAX_TEAM_SIZE)) {
      throw new HttpsError('failed-precondition', 'That team is full.');
    }

    const now = new Date();
    tx.delete(member.ref);
    tx.create(toRef.collection('members').doc(uid), { ...member.data(), teamId: toTeamId, updatedAt: now });
    tx.update(fromRef, { memberCount: FieldValue.increment(-1), updatedAt: now });
    tx.update(toRef, { memberCount: FieldValue.increment(1), updatedAt: now });
    tx.set(db.doc(`joinAttempts/${uid}`), { teamId: toTeamId, leftTeamId: FieldValue.delete() }, { merge: true });
  });

  await syncTeamClaims(uid);
  return { teamId: toTeamId };
});
