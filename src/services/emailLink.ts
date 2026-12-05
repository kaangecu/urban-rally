import { isSignInWithEmailLink, sendSignInLinkToEmail, signInWithEmailLink } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseAuth, getFirebaseFunctions } from './firebase.service';

/** Where the email waits for the link, so the same browser need not ask again. */
export const EMAIL_FOR_LINK_KEY = 'urban-rally-email-for-link';

export type EmailLinkResult = 'none' | 'signed-in' | 'cancelled' | 'expired' | 'wrong-email';

function remember(email: string | null) {
  try {
    if (email) localStorage.setItem(EMAIL_FOR_LINK_KEY, email);
    else localStorage.removeItem(EMAIL_FOR_LINK_KEY);
  } catch {
    // Private mode: the player is asked for the email when the link opens
  }
}

/**
 * Puts the email on the player's account (addEmail function), then mails a
 * sign-in link that brings them back to this account on any device.
 */
export async function sendEmailLink(email: string, appUrl = window.location.origin): Promise<void> {
  const trimmed = email.trim();
  await httpsCallable(getFirebaseFunctions(), 'addEmail')({ email: trimmed });
  await sendSignInLinkToEmail(getFirebaseAuth(), trimmed, {
    url: new URL('/', appUrl).href,
    handleCodeInApp: true,
  });
  remember(trimmed);
}

/**
 * Signs in when the page was opened from an email link. In another browser
 * the email isn't stored, so `askEmail` asks the player for it again.
 */
export async function completeEmailLink(
  href: string,
  askEmail: () => Promise<string | null>,
): Promise<EmailLinkResult> {
  const auth = getFirebaseAuth();
  if (!isSignInWithEmailLink(auth, href)) return 'none';

  let email: string | null = null;
  try {
    email = localStorage.getItem(EMAIL_FOR_LINK_KEY);
  } catch {
    // Private mode
  }
  email ??= await askEmail();
  if (!email?.trim()) return 'cancelled';

  try {
    await signInWithEmailLink(auth, email.trim(), href);
    remember(null);
    return 'signed-in';
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'auth/invalid-email') return 'wrong-email';
    if (code === 'auth/invalid-action-code' || code === 'auth/expired-action-code') return 'expired';
    throw error;
  }
}
