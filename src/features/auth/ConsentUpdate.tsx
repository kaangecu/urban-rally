import { useState } from 'react';
import { CONSENT_VERSION, needsConsent } from '../../../shared/legal';
import { acceptConsent } from '../../services/consent.service';
import { loadNewestApp } from '../../utils/appUpdate';
import { LegalModal } from '../../components/legal/LegalModal';
import { PrivacyPolicy } from '../../components/legal/PrivacyPolicy';
import { TermsOfService } from '../../components/legal/TermsOfService';

interface ConsentUpdateProps {
  /** From the member record; null while it is loading */
  acceptedVersion: string | undefined | null;
}

/** Blocks the game until a returning player accepts updated terms (I4). */
export function ConsentUpdate({ acceptedVersion }: ConsentUpdateProps) {
  const [agreed, setAgreed] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<'terms' | 'privacy' | null>(null);

  if (acceptedVersion === null || !needsConsent(acceptedVersion)) return null;

  const accept = async () => {
    setSending(true);
    setError(null);
    try {
      await acceptConsent(CONSENT_VERSION);
    } catch (err) {
      // An old app version sends old terms: load the new app and its texts
      if ((err as { details?: { reason?: string } })?.details?.reason === 'consent-outdated') {
        void loadNewestApp();
        return;
      }
      setError('Could not save. Check your connection and try again.');
      setSending(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="consent-title" className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 text-gray-900 shadow-xl">
        <h2 id="consent-title" className="text-lg font-bold">We updated our terms</h2>
        <p className="mt-2 text-base">
          Please read the new{' '}
          <button type="button" className="underline" onClick={() => setOpen('terms')}>terms</button> and{' '}
          <button type="button" className="underline" onClick={() => setOpen('privacy')}>privacy policy</button> to keep playing.
        </p>
        <label className="mt-4 flex min-h-11 items-center gap-3 text-base">
          <input type="checkbox" className="h-5 w-5" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          I accept the terms and the privacy policy
        </label>
        {error && <p role="alert" className="mt-2 text-base text-red-700">{error}</p>}
        <button
          type="button"
          disabled={!agreed || sending}
          onClick={accept}
          className="mt-4 min-h-11 w-full rounded-xl bg-[var(--color-primary,#1a56db)] px-4 font-semibold text-white disabled:opacity-50"
        >
          Accept and continue
        </button>
      </div>
      <LegalModal isOpen={open === 'terms'} onClose={() => setOpen(null)} title={{ en: 'Terms of Service', de: 'Nutzungsbedingungen' }}>
        {(lang) => <TermsOfService lang={lang} />}
      </LegalModal>
      <LegalModal isOpen={open === 'privacy'} onClose={() => setOpen(null)} title={{ en: 'Privacy Policy', de: 'Datenschutzerklärung' }}>
        {(lang) => <PrivacyPolicy lang={lang} />}
      </LegalModal>
    </div>
  );
}
