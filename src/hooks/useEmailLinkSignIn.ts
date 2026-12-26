import { useEffect } from 'react';
import { completeEmailLink } from '../services/emailLink';
import { useAuthStore } from '../store/authStore';
import { reportError } from '../services/monitoring';

const MESSAGES = {
  expired: 'This sign-in link has expired or was already used. Ask for a new one from the game.',
  'wrong-email': 'That email does not match the sign-in link. Open the link again and check the address.',
  'email-in-use': 'This email already belongs to another player account, so it was not added to this one.',
  'other-device': 'Open this link on the phone you play on, in the same app you play in. That saves your email to your team.',
} as const;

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
        if (result === 'expired' || result === 'wrong-email' || result === 'email-in-use' || result === 'other-device') {
          useAuthStore.getState().setError(MESSAGES[result]);
        }
      })
      .catch((error) => {
        console.error('[useEmailLinkSignIn]', error);
        void reportError(error);
        useAuthStore.getState().setError('Could not sign in with this link. Please try again.');
      });
  }, []);
}
