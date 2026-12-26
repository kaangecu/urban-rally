import { doc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFirestore, getFirebaseFunctions } from './firebase.service';

/** Records that the player accepted this version of the terms (I4). */
export async function acceptConsent(consentVersion: string): Promise<void> {
  await httpsCallable(getFirebaseFunctions(), 'acceptConsent')({ consentVersion });
}

/**
 * Calls back with the consent version on the player's member record, or
 * onMissing when the server says the record is gone or can't be read (the
 * player was moved to another team, or deleted their data). An offline load
 * that hasn't cached the record yet, and a network error, are not "missing".
 */
export function watchConsentVersion(
  teamId: string,
  uid: string,
  onVersion: (version: string | undefined) => void,
  onMissing: () => void,
) {
  return onSnapshot(
    doc(getFirebaseFirestore(), 'teams', teamId, 'members', uid),
    (snapshot) => {
      if (snapshot.exists()) onVersion(snapshot.get('consentVersion') as string | undefined);
      else if (!snapshot.metadata.fromCache) onMissing();
    },
    (error) => {
      if ((error as { code?: string }).code === 'permission-denied') onMissing();
    },
  );
}
