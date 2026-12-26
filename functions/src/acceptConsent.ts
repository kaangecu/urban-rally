import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { CONSENT_VERSION } from '../../shared/legal';

/**
 * A returning player accepts updated terms (I4). Consent is written only by
 * functions, so the member can't backdate it from a client.
 */
export const acceptConsent = onCall<unknown, Promise<{ consentVersion: string }>>(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const teamId = request.auth.token.teamId;
  if (typeof teamId !== 'string') throw new HttpsError('permission-denied', 'Join a team first.');
  const version = (request.data as { consentVersion?: unknown } | undefined)?.consentVersion;
  if (version !== CONSENT_VERSION) {
    throw new HttpsError('failed-precondition', 'The terms have changed again.', { reason: 'consent-outdated' });
  }
  const memberRef = getFirestore().doc(`teams/${teamId}/members/${request.auth.uid}`);
  const now = new Date();
  try {
    await memberRef.update({ consentVersion: CONSENT_VERSION, consentAt: now, updatedAt: now });
  } catch {
    throw new HttpsError('not-found', 'You are not on this team any more.');
  }
  return { consentVersion: CONSENT_VERSION };
});
