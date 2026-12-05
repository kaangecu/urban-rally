import { useEffect, useState } from 'react';
import { getFirebaseAuth } from '../services/firebase.service';
import { watchConsentVersion } from '../services/consent.service';

/** The consent version on the player's member record; null while loading. */
export function useConsentVersion(teamId: string | undefined): string | undefined | null {
  const [state, setState] = useState<{ teamId?: string; version: string | undefined | null }>({ version: null });
  const uid = getFirebaseAuth().currentUser?.uid;

  useEffect(() => {
    if (!teamId || !uid) return;
    return watchConsentVersion(teamId, uid, (version) => setState({ teamId, version }));
  }, [teamId, uid]);

  return state.teamId === teamId ? state.version : null;
}
