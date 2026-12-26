/**
 * Whether callables refuse requests without a valid App Check token (H4).
 * Set per project in functions/.env.<projectId>; the emulator never
 * enforces, because local runs have no reCAPTCHA.
 */
export function enforceAppCheck(env: Record<string, string | undefined>): boolean {
  return env.ENFORCE_APP_CHECK === 'true' && env.FUNCTIONS_EMULATOR !== 'true';
}
