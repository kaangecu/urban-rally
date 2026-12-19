import { doc, getDoc, setDoc } from 'firebase/firestore';
import { getIdToken, signInAnonymously } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseAuth, getFirebaseFirestore, getFirebaseFunctions } from './firebase.service';
import { getTenantById } from './tenant.service';
import type { Team, Tenant } from '../../shared/schema';
import { teamConverter } from '../../shared/converters';

export interface JoinRequest {
  code: string;
  displayName: string;
  email: string;
  consentVersion: string;
}

interface JoinTeamResult {
  teamId: string;
  tenantId: string;
  eventId: string;
}

/**
 * Joins the team with this code through the joinTeam function (B1), then
 * refreshes the token so the rules see the new teamId claim.
 */
export async function joinTeamWithCode(request: JoinRequest): Promise<{ team: Team; tenant: Tenant }> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser ?? (await signInAnonymously(auth)).user;

  const joinTeam = httpsCallable<Omit<JoinRequest, 'email'>, JoinTeamResult>(getFirebaseFunctions(), 'joinTeam');
  const { data } = await joinTeam({
    code: request.code,
    displayName: request.displayName,
    consentVersion: request.consentVersion,
  });
  await getIdToken(user, true);

  if (request.email.trim()) {
    const memberRef = doc(getFirebaseFirestore(), 'teams', data.teamId, 'members', user.uid);
    await setDoc(memberRef, { email: request.email.trim() }, { merge: true });
  }

  return loadTeam(data.teamId);
}

/**
 * Frees the player's slot on their team (leaveTeam function). Used when an
 * anonymous player logs out: that account can't sign in again, so its seat
 * would stay taken.
 */
export async function leaveTeam(): Promise<void> {
  await httpsCallable(getFirebaseFunctions(), 'leaveTeam')({});
}

/** Reads the team and its tenant. Needs the teamId claim on the token. */
export async function loadTeam(teamId: string): Promise<{ team: Team; tenant: Tenant }> {
  const team = await getTeamById(teamId);
  const tenant = team && (await getTenantById(team.tenantId));
  if (!team || !tenant) throw new Error('Team not found');
  return { team, tenant };
}

/** Turns a joinTeam error into a message a player can act on. */
export function joinErrorMessage(error: unknown): string {
  const { code, details } = (error ?? {}) as { code?: string; details?: { reason?: string } };
  if (details?.reason === 'consent-outdated') return 'The terms have changed. Loading the new version of the app…';
  switch (code?.replace(/^functions\//, '')) {
    case 'not-found':
      return 'No team has this code. Check it and try again.';
    case 'resource-exhausted':
      return 'Too many wrong codes. Try again in 10 minutes.';
    case 'invalid-argument':
      return 'Check your code and name, then try again.';
    case 'unavailable':
    case 'deadline-exceeded':
      return 'No connection. Check your internet and try again.';
    case 'failed-precondition':
      switch (details?.reason) {
        case 'team-full':
          return 'This team is full. Ask your organiser for another code.';
        case 'already-on-team':
          return 'You are already on another team. Ask an organiser to move you.';
        default:
          return 'This event is not running right now. Ask your organiser.';
      }
    default:
      return 'Something went wrong. Please try again.';
  }
}

/**
 * Get team by ID
 */
export async function getTeamById(teamId: string): Promise<Team | null> {
  const teamDoc = await getDoc(doc(getFirebaseFirestore(), 'teams', teamId));
  return teamDoc.exists() ? teamConverter.fromFirestore(teamDoc.id, teamDoc.data()) : null;
}
