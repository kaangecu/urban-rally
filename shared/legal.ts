// The terms and privacy version lives in ./consent (I4): joinTeam and
// acceptConsent record only that version, and the app asks returning players
// again when their member record holds an older one. Bump it in the same PR
// that changes the texts in src/components/legal/.
import { CONSENT_VERSION } from './consent';

export { CONSENT_VERSION };

export function needsConsent(accepted: string | undefined, current: string = CONSENT_VERSION): boolean {
  return accepted !== current;
}
