import { useEffect } from 'react';
import { completeEmailLink } from '../services/emailLink';
import { useAuthStore } from '../store/authStore';
import { useTaskStore } from '../store/taskStore';

const SAVED = 'Your email is saved. A new sign-in link brings you back to this team on any phone.';
const FAILED = 'Could not sign in with this link. Please try again.';

const MESSAGES = {
  expired: 'This sign-in link has expired or was already used. Ask for a new one from the game.',
  'wrong-email': 'That email does not match the sign-in link. Open the link again and check the address.',
  'email-in-use': 'This email already belongs to another player account, so it was not added to this one.',
  'other-device': 'Open this link on the phone you play on, in the same app you play in. That saves your email to your team.',
  'no-account': 'No team has saved this email yet. Join with your team code, then save your email from the team menu.',
} as const;

/**
 * In the game (the link was opened on the phone that plays) the result shows
 * as a notice; on the join screen it shows with the form, which reads authStore.error.
 */
function show(message: string, tone: 'success' | 'danger') {
  if (useAuthStore.getState().team) useTaskStore.getState().setNotice(message, tone);
  else if (tone === 'danger') useAuthStore.getState().setError(message);
}

// A link's code works once, so React's StrictMode double effect must not use it twice
let handledHref: string | null = null;

/**
 * Finishes an email-link sign-in when the app opens from the link (B4).
 * useAuthSession then loads the team from the account's teamId claim.
 */
export function useEmailLinkSignIn() {
  useEffect(() => {
    if (handledHref === window.location.href) return;
    handledHref = window.location.href;
    const askEmail = async () => window.prompt('Which email did you send the sign-in link to?');
    completeEmailLink(window.location.href, askEmail)
      .then((result) => {
        if (result === 'none') return;
        // Drop the one-time code from the address bar
        window.history.replaceState(null, '', window.location.pathname);
        if (result === 'saved') show(SAVED, 'success');
        if (result === 'expired' || result === 'wrong-email' || result === 'email-in-use' || result === 'other-device' || result === 'no-account') {
          show(MESSAGES[result], 'danger');
        }
      })
      .catch((error) => {
        console.error('[useEmailLinkSignIn]', error);
        show(FAILED, 'danger');
      });
  }, []);
}
