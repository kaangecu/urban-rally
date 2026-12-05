import { doc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFirestore, getFirebaseFunctions } from './firebase.service';

/** Records that the player accepted this version of the terms (I4). */
export async function acceptConsent(consentVersion: string): Promise<void> {
  await httpsCallable(getFirebaseFunctions(), 'acceptConsent')({ consentVersion });
}

/**
 * Calls back with the consent version on the player's member record, or
 * onMissing when the record is gone or can't be read (the player was moved
 * to another team, or deleted their data).
 */
export function watchConsentVersion(
  teamId: string,
  uid: string,
  onVersion: (version: string | undefined) => void,
  onMissing: () => void,
) {
  return onSnapshot(
    doc(getFirebaseFirestore(), 'teams', teamId, 'members', uid),
    (snapshot) => (snapshot.exists() ? onVersion(snapshot.get('consentVersion') as string | undefined) : onMissing()),
    () => onMissing(),
  );
}
