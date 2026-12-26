import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { membershipsOf } from './members';
import { CONSENT_VERSION } from '../../shared/consent';
import { memberConverter } from '../../shared/converters';
import { rushMinInstances } from './options';
import type { Event, Member, Team, Tenant } from '../../shared/schema';

// See docs/specs/data-model.md and login decisions 1 to 7.
const MAX_WRONG_CODES = 5;
const WRONG_CODE_WINDOW_MS = 10 * 60 * 1000;
const DEFAULT_MAX_TEAM_SIZE = 6;
const MAX_NAME_LENGTH = 50;

interface JoinTeamRequest {
  code: string;
  displayName: string;
  consentVersion: string;
}

export interface JoinTeamResult {
  teamId: string;
  tenantId: string;
  eventId: string;
}

type Reason = 'already-on-team' | 'team-inactive' | 'event-inactive' | 'tenant-inactive' | 'team-full';

const refuse = (reason: Reason, message: string) => new HttpsError('failed-precondition', message, { reason });

function parseRequest(data: unknown): JoinTeamRequest {
  const { code, displayName, consentVersion } = (data ?? {}) as Partial<Record<keyof JoinTeamRequest, unknown>>;
  if (typeof code !== 'string' || !code.trim() || code.length > 32) {
    throw new HttpsError('invalid-argument', 'Enter your team code.');
  }
  if (typeof displayName !== 'string' || !displayName.trim() || displayName.trim().length > MAX_NAME_LENGTH) {
    throw new HttpsError('invalid-argument', `Enter a name of 1 to ${MAX_NAME_LENGTH} characters.`);
  }
  if (typeof consentVersion !== 'string' || !consentVersion.trim()) {
    throw new HttpsError('invalid-argument', 'Accept the terms and privacy policy first.');
  }
  // Consent only counts for the current texts, so an old app can't record consent to outdated ones
  if (consentVersion.trim() !== CONSENT_VERSION) {
    // The reason tells the app to load its newest version (I4)
    throw new HttpsError('invalid-argument', 'The terms have changed. Reload the app and accept them again.', { reason: 'consent-outdated' });
  }
  return { code: code.trim().toUpperCase(), displayName: displayName.trim(), consentVersion: consentVersion.trim() };
}

/**
 * Adds the signed-in player to the team with this code. Everything the
 * rules trust (team, tenant, claims) comes from the server; the caller only
 * supplies the code, their name and the consent version they accepted.
 */
export const joinTeam = onCall<unknown, Promise<JoinTeamResult>>({ minInstances: rushMinInstances }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in first.');
  }
  const uid = request.auth.uid;
  const { code, displayName, consentVersion } = parseRequest(request.data);
  const db = getFirestore();
  const auth = getAuth();

  // Rate limit: once a uid has 5 wrong codes in 10 minutes, every attempt is
  // refused until the window ends, so the 6th guess can't succeed either.
  // The check, lookup and count share one transaction, so parallel guesses
  // from one uid are serialised instead of all passing the check at once.
  const attemptsRef = db.doc(`joinAttempts/${uid}`);
  const lookup = await db.runTransaction(async (tx) => {
    const attempts = (await tx.get(attemptsRef)).data() as { failures: number; windowStart: number } | undefined;
    const inWindow = attempts !== undefined && Date.now() - attempts.windowStart < WRONG_CODE_WINDOW_MS;
    if (inWindow && attempts.failures >= MAX_WRONG_CODES) return 'blocked';

    const matches = await tx.get(db.collection('teams').where('accessCode', '==', code).limit(1));
    if (!matches.empty) return matches.docs[0].ref;

    // merge: the record also holds the uid's team (set on join), which a wrong code must not wipe
    tx.set(
      attemptsRef,
      inWindow ? { failures: attempts.failures + 1, windowStart: attempts.windowStart } : { failures: 1, windowStart: Date.now() },
      { merge: true },
    );
    return 'not-found';
  });
  if (lookup === 'blocked') {
    throw new HttpsError('resource-exhausted', 'Too many wrong codes. Try again in 10 minutes.');
  }
  if (lookup === 'not-found') {
    throw new HttpsError('not-found', 'No team has this code.');
  }

  const teamRef = lookup;
  const teamId = teamRef.id;
  const claims = (await auth.getUser(uid)).customClaims ?? {};

  const memberRef = teamRef.collection('members').doc(uid);
  const result = await db.runTransaction(async (tx) => {
    const team = (await tx.get(teamRef)).data() as Omit<Team, 'id'>;
    const result: JoinTeamResult = { teamId, tenantId: team.tenantId, eventId: team.eventId };

    // The one-team record is read and written in this transaction, so two
    // parallel joins from one uid run one after the other
    const previousTeamId = ((await tx.get(attemptsRef)).get('teamId') ?? claims.teamId) as string | undefined;
    const memberships = await membershipsOf(db, uid, tx);
    const isMember = memberships.some((member) => member.teamRef.id === teamId);

    // Joining the current team again is a no-op, so a retry after a lost
    // response is safe. A member doc at an older team isn't: going back to
    // it runs the checks below, so an ended event refuses.
    if (isMember && (!previousTeamId || previousTeamId === teamId)) return result;

    // One team per event, checked against every team the uid is on at this
    // event, not only the last one. A team at another event doesn't count:
    // the same phone can play Welcome Week and next month's rally.
    const teamsOfUid = memberships.length > 0 ? await tx.getAll(...memberships.map((member) => member.teamRef)) : [];
    const otherHere = teamsOfUid.some((other) => other.id !== teamId && other.get('eventId') === team.eventId);
    if (previousTeamId && previousTeamId !== teamId) {
      const previous = await tx.get(db.doc(`teams/${previousTeamId}`));
      if (!previous.exists || previous.get('eventId') === team.eventId) {
        throw refuse('already-on-team', 'You are already on another team. Ask an organiser to move you.');
      }
    }
    if (otherHere) throw refuse('already-on-team', 'You are already on another team. Ask an organiser to move you.');

    const [event, tenant] = await Promise.all([
      tx.get(db.doc(`events/${team.eventId}`)).then((snap) => snap.data() as Omit<Event, 'id'> | undefined),
      tx.get(db.doc(`tenants/${team.tenantId}`)).then((snap) => snap.data() as Omit<Tenant, 'id'> | undefined),
    ]);
    if (!team.isActive) throw refuse('team-inactive', 'This team is not active.');
    if (!event?.isActive) throw refuse('event-inactive', 'This event is not running.');
    if (!tenant?.isActive) throw refuse('tenant-inactive', 'This organisation is not active.');
    if ((team.memberCount ?? 0) >= (event.maxTeamSize ?? DEFAULT_MAX_TEAM_SIZE)) {
      throw refuse('team-full', 'This team is full.');
    }

    // Back on a team the uid already has a seat on (another event that still runs)
    if (isMember) {
      tx.set(attemptsRef, { teamId }, { merge: true });
      return result;
    }

    const now = new Date();
    const member: Member = {
      id: uid,
      tenantId: team.tenantId,
      teamId,
      displayName,
      consentVersion,
      consentAt: now,
      joinedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    // id is stored too (the converter drops it), so membershipsOf can find every team of a uid
    tx.create(memberRef, { ...memberConverter.toFirestore(member), id: uid });
    tx.update(teamRef, { memberCount: FieldValue.increment(1), updatedAt: now });
    tx.set(attemptsRef, { teamId }, { merge: true });
    return result;
  });

  // Set every time, so a retry repairs a join whose claims write failed.
  // Other claims (staff roles) are kept, so an organiser who joins a team to
  // test doesn't lose staff access. eventId lets the rules hide other events.
  await auth.setCustomUserClaims(uid, { ...claims, teamId: result.teamId, tenantId: result.tenantId, eventId: result.eventId });
  return result;
});
