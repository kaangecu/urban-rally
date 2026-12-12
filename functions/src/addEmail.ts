import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

/**
 * Copies the caller's verified email onto their member doc. The email gets on
 * the account only by opening the sign-in link (the client links it with
 * linkWithCredential), so nobody can put someone else's address on an
 * account before that person proves they own it (B4, blocking question 2).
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
  if (typeof token.email !== 'string' || token.email_verified !== true) {
    throw new HttpsError('failed-precondition', 'Open the sign-in link from your email first.');
  }

  const email = token.email.toLowerCase();
  await getFirestore().doc(`teams/${teamId}/members/${uid}`).set({ email, updatedAt: new Date() }, { merge: true });
  return { email };
});
