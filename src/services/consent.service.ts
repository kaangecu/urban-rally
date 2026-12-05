import { doc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFirestore, getFirebaseFunctions } from './firebase.service';

/** Records that the player accepted this version of the terms (I4). */
export async function acceptConsent(consentVersion: string): Promise<void> {
  await httpsCallable(getFirebaseFunctions(), 'acceptConsent')({ consentVersion });
}

/** Calls back with the consent version on the player's member record. */
export function watchConsentVersion(teamId: string, uid: string, onVersion: (version: string | undefined) => void) {
  return onSnapshot(doc(getFirebaseFirestore(), 'teams', teamId, 'members', uid), (snapshot) =>
    onVersion(snapshot.get('consentVersion') as string | undefined),
  );
}
