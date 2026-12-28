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
  // update, not set: a token from before leaveTeam or moveMember must not
  // create a member doc on the old team (#170)
  try {
    await getFirestore().doc(`teams/${teamId}/members/${uid}`).update({ email, updatedAt: new Date() });
  } catch (error) {
    if ((error as { code?: number }).code === 5) {
      throw new HttpsError('failed-precondition', 'You are not on this team any more. Reopen the app.');
    }
    throw error;
  }
  return { email };
});
