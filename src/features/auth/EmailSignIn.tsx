import { useId, useState, type FormEvent } from 'react';
import { Mail } from 'lucide-react';
import { sendSignInLink } from '../../services/emailLink';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Join screen (#165): a player who saved an email gets a sign-in link, after
 * logging out or on a new phone. Follows the join screen's own styles until
 * the screen is ported to the design system (#35).
 */
export function EmailSignIn() {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState('');
  const inputId = useId();
  const messageId = useId();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 min-h-touch px-4 rounded-lg font-semibold text-blue-700 dark:text-blue-300 hover:underline focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <Mail className="w-5 h-5" aria-hidden="true" />
        Saved an email? Get a sign-in link
      </button>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!EMAIL.test(trimmed)) {
      setError('That email address does not look right. Check it and try again.');
      return;
    }
    setError(null);
    setState('sending');
    try {
      await sendSignInLink(trimmed);
      setSentTo(trimmed);
      setState('sent');
    } catch (err) {
      console.error('[EmailSignIn] Link not sent', err);
      setError('Could not send the link. Check your connection and try again.');
      setState('idle');
    }
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      className="text-left bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-6 space-y-4"
    >
      <p className="text-gray-700 dark:text-gray-300">
        Saved your email in the game before? We send a link that brings you back to your team.
      </p>
      <div>
        <label htmlFor={inputId} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
          Email you saved
        </label>
        <input
          id={inputId}
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setError(null);
          }}
          placeholder="e.g., alex@example.com"
          autoComplete="email"
          // The button that opened the form is gone, so focus moves here
          autoFocus
          aria-invalid={!!error}
          aria-describedby={messageId}
          className={`w-full px-4 py-3 text-base border-2 rounded-lg ${
            error ? 'border-red-500 focus:border-red-600' : 'border-gray-300 dark:border-gray-600 focus:border-blue-500'
          } dark:bg-gray-700 dark:text-white`}
        />
      </div>
      <div id={messageId} role="status">
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        {state === 'sent' && !error && (
          <p className="text-sm text-gray-700 dark:text-gray-300">
            Sent. Open the link in the email to {sentTo} on this phone to get back to your team. No email after a few
            minutes? Check your spam folder.
          </p>
        )}
      </div>
      <button
        type="submit"
        disabled={state === 'sending'}
        className="w-full min-h-touch py-3 px-6 rounded-lg font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
      >
        {state === 'sending' ? 'Sending…' : state === 'sent' ? 'Email me a link again' : 'Email me a link'}
      </button>
    </form>
  );
}
