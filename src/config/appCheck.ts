/**
 * App Check with reCAPTCHA Enterprise (H4). Off on the emulators and when no
 * site key is configured; local dev against staging uses a debug token
 * registered in the Firebase console.
 */
export interface AppCheckSetup {
  siteKey: string;
  debugToken?: string;
}

export function appCheckSetup(
  env: Record<string, string | boolean | undefined>,
  { dev, emulator }: { dev: boolean; emulator: boolean },
): AppCheckSetup | null {
  const siteKey = env.VITE_RECAPTCHA_SITE_KEY;
  if (emulator || typeof siteKey !== 'string' || !siteKey) return null;
  const debugToken = env.VITE_APPCHECK_DEBUG_TOKEN;
  return dev && typeof debugToken === 'string' && debugToken ? { siteKey, debugToken } : { siteKey };
}
