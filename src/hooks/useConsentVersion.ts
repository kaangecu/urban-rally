import { useEffect, useState } from 'react';
import { getFirebaseAuth } from '../services/firebase.service';
import { watchConsentVersion } from '../services/consent.service';

/**
 * The consent version on the player's member record; null while loading or
 * when the record is missing. A missing record calls onMissing instead of
 * asking for consent, because acceptConsent can't succeed without one.
 * Pass a stable onMissing (useCallback).
 */
export function useConsentVersion(teamId: string | undefined, onMissing: () => void): string | undefined | null {
  const [state, setState] = useState<{ teamId?: string; version: string | undefined | null }>({ version: null });
  const uid = getFirebaseAuth().currentUser?.uid;

  useEffect(() => {
    if (!teamId || !uid) return;
    return watchConsentVersion(
      teamId,
      uid,
      (version) => setState({ teamId, version }),
      () => {
        setState({ teamId, version: null });
        onMissing();
      },
    );
  }, [teamId, uid, onMissing]);

  return state.teamId === teamId ? state.version : null;
}
