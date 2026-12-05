// Version of the terms and privacy texts (I4). joinTeam and acceptConsent
// record only this version, and the app asks returning players again when
// their member record holds an older one. Bump it in the same PR that
// changes the texts in src/components/legal/.
export const CONSENT_VERSION = '2026-10';

export function needsConsent(accepted: string | undefined, current: string = CONSENT_VERSION): boolean {
  return accepted !== current;
}
