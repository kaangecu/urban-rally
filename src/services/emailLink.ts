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
/** The account that asked for the link: only that account gets the email. */
const UID_FOR_LINK_KEY = 'urban-rally-uid-for-link';
/** Set when the link was asked for on the join screen: it signs in, never links */
const SIGN_IN_KEY = 'urban-rally-link-signs-in';

export type EmailLinkResult =
  | 'none' | 'saved' | 'signed-in' | 'cancelled' | 'expired' | 'wrong-email' | 'email-in-use' | 'other-device' | 'no-account';

function remember(email: string | null, uid?: string, signIn = false) {
  try {
    if (email) localStorage.setItem(EMAIL_FOR_LINK_KEY, email);
    else localStorage.removeItem(EMAIL_FOR_LINK_KEY);
    if (email && uid) localStorage.setItem(UID_FOR_LINK_KEY, uid);
    else localStorage.removeItem(UID_FOR_LINK_KEY);
    if (email && signIn) localStorage.setItem(SIGN_IN_KEY, '1');
    else localStorage.removeItem(SIGN_IN_KEY);
  } catch {
    // Private mode: the player is asked for the email when the link opens
  }
}

/** Logout: the next player on this phone must not get this player's email. */
export function forgetEmailForLink() {
  remember(null);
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
  remember(trimmed, getFirebaseAuth().currentUser?.uid);
}

/**
 * Join screen (#165): mails a link that signs in to the account that saved
 * this email, after a logout or on a new phone. Firebase sends it whether or
 * not an account has the email, so the screen gives nothing away.
 */
export async function sendSignInLink(email: string, appUrl = window.location.origin): Promise<void> {
  const trimmed = email.trim();
  await sendSignInLinkToEmail(getFirebaseAuth(), trimmed, {
    url: new URL('/', appUrl).href,
    handleCodeInApp: true,
  });
  remember(trimmed, undefined, true);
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

  // Auth must have restored the session before currentUser means anything
  await auth.authStateReady?.();

  let stored: string | null = null;
  let askedBy: string | null = null;
  let signIn = false;
  try {
    stored = localStorage.getItem(EMAIL_FOR_LINK_KEY);
    askedBy = localStorage.getItem(UID_FOR_LINK_KEY);
    signIn = localStorage.getItem(SIGN_IN_KEY) === '1';
  } catch {
    // Private mode
  }

  const user = auth.currentUser;
  // Another player signed in on this phone since the link was asked for
  if (stored && askedBy && user && askedBy !== user.uid) {
    remember(null);
    stored = null;
  }
  if (stored && user?.isAnonymous && !signIn) {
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
    const credential = await signInWithEmailLink(auth, email.trim(), href);
    remember(null);
    // No account had this email yet, so Firebase made a new one with no team:
    // the link was opened outside the browser the game runs in. Remove it, so
    // the email stays free for the player's real account.
    const meta = credential?.user?.metadata;
    if (meta?.creationTime && meta.creationTime === meta.lastSignInTime) {
      await credential.user.delete();
      // Asked for on the join screen: no team has saved this email
      return signIn ? 'no-account' : 'other-device';
    }
    return 'signed-in';
  } catch (error) {
    return linkError(error);
  }
}
