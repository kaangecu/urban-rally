import { useState } from 'react';
import { CONSENT_VERSION, needsConsent } from '../../../shared/legal';
import { acceptConsent } from '../../services/consent.service';
import { loadNewestApp } from '../../utils/appUpdate';
import { LegalModal } from '../../components/legal/LegalModal';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Checkbox } from '../../components/ui/Checkbox';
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
    <div role="dialog" aria-modal="true" aria-labelledby="consent-title" className="fixed inset-0 z-50 flex items-end justify-center bg-scrim p-4 sm:items-center">
      <div className="flex w-full max-w-md flex-col gap-4 rounded-card border border-line bg-surface p-6 text-text">
        <h2 id="consent-title" className="font-display text-title font-bold">We updated our terms</h2>
        <p className="text-base text-text-muted">
          Please read the new{' '}
          <button type="button" className="min-h-touch text-text underline underline-offset-4" onClick={() => setOpen('terms')}>terms</button> and{' '}
          <button type="button" className="min-h-touch text-text underline underline-offset-4" onClick={() => setOpen('privacy')}>privacy policy</button> to keep playing.
        </p>
        <Checkbox label="I accept the terms and the privacy policy" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        {error && <Alert variant="danger" title={error} />}
        <Button block disabled={!agreed || sending} loading={sending} onClick={accept}>
          Accept and continue
        </Button>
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
