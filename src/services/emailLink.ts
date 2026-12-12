import {
  EmailAuthProvider,
  getIdToken,
  isSignInWithEmailLink,
  linkWithCredential,
  sendSignInLinkToEmail,
  signInWithEmailLink,
} from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseAuth, getFirebaseFunctions } from './firebase.service';

/** Where the email waits for the link, so the same browser need not ask again. */
export const EMAIL_FOR_LINK_KEY = 'urban-rally-email-for-link';

export type EmailLinkResult = 'none' | 'saved' | 'signed-in' | 'cancelled' | 'expired' | 'wrong-email' | 'email-in-use';

function remember(email: string | null) {
  try {
    if (email) localStorage.setItem(EMAIL_FOR_LINK_KEY, email);
    else localStorage.removeItem(EMAIL_FOR_LINK_KEY);
  } catch {
    // Private mode: the player is asked for the email when the link opens
  }
}

/**
 * Mails a sign-in link. Nothing goes on the account yet: opening the link on
 * this phone proves the address and links it (completeEmailLink), so nobody
 * can claim someone else's email first (B4, blocking question 2).
 */
export async function sendEmailLink(email: string, appUrl = window.location.origin): Promise<void> {
  const trimmed = email.trim();
  await sendSignInLinkToEmail(getFirebaseAuth(), trimmed, {
    url: new URL('/', appUrl).href,
    handleCodeInApp: true,
  });
  remember(trimmed);
}

function linkError(error: unknown): EmailLinkResult {
  const code = (error as { code?: string }).code;
  if (code === 'auth/invalid-email') return 'wrong-email';
  if (code === 'auth/invalid-action-code' || code === 'auth/expired-action-code') return 'expired';
  if (code === 'auth/credential-already-in-use' || code === 'auth/email-already-in-use') return 'email-in-use';
  throw error;
}

/**
 * Handles a page opened from an email link. On the phone that asked for it
 * (the email is remembered there), the link is added to the anonymous
 * account, so the same uid keeps its team and now has a verified email.
 * Anywhere else it signs in to the account that owns the email; in another
 * browser `askEmail` asks for the address again.
 */
export async function completeEmailLink(
  href: string,
  askEmail: () => Promise<string | null>,
): Promise<EmailLinkResult> {
  const auth = getFirebaseAuth();
  if (!isSignInWithEmailLink(auth, href)) return 'none';

  let stored: string | null = null;
  try {
    stored = localStorage.getItem(EMAIL_FOR_LINK_KEY);
  } catch {
    // Private mode
  }

  const user = auth.currentUser;
  if (stored && user?.isAnonymous) {
    try {
      await linkWithCredential(user, EmailAuthProvider.credentialWithLink(stored, href));
      await getIdToken(user, true);
      await httpsCallable(getFirebaseFunctions(), 'addEmail')({});
      remember(null);
      return 'saved';
    } catch (error) {
      return linkError(error);
    }
  }

  const email = stored ?? (await askEmail());
  if (!email?.trim()) return 'cancelled';

  try {
    await signInWithEmailLink(auth, email.trim(), href);
    remember(null);
    return 'signed-in';
  } catch (error) {
    return linkError(error);
  }
}
