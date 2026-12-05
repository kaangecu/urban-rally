import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

// Loose check; the sign-in link proves the address works.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Puts an email on the caller's anonymous account (same uid, unverified)
 * and on their member doc. The client then sends a sign-in link to it:
 * opening that link on any device signs in to this uid, so the teamId claim
 * and the team's score come along (B4, login decision 2).
 */
export const addEmail = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in first.');
  }
  const { uid, token } = request.auth;
  const teamId = token.teamId;
  if (typeof teamId !== 'string') {
    throw new HttpsError('permission-denied', 'Join a team first.');
  }

  const raw = (request.data as { email?: unknown } | undefined)?.email;
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 254) {
    throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  }

  const auth = getAuth();
  const user = await auth.getUser(uid);
  if (user.emailVerified && user.email !== email) {
    throw new HttpsError('failed-precondition', 'This account already has an email.');
  }

  try {
    await auth.updateUser(uid, { email, emailVerified: user.email === email && user.emailVerified });
  } catch (error) {
    if ((error as { code?: string }).code === 'auth/email-already-exists') {
      throw new HttpsError('already-exists', 'Another player already uses this email.');
    }
    throw error;
  }

  await getFirestore().doc(`teams/${teamId}/members/${uid}`).set({ email, updatedAt: new Date() }, { merge: true });
  return { email };
});
