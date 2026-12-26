import { describe, expect, it } from 'vitest';
import { appCheckSetup } from './appCheck';

describe('appCheckSetup', () => {
  it('uses the reCAPTCHA Enterprise key in a deployed build', () => {
    expect(appCheckSetup({ VITE_RECAPTCHA_SITE_KEY: 'site-key' }, { dev: false, emulator: false })).toEqual({ siteKey: 'site-key' });
  });

  it('is off on the emulators, which need no token', () => {
    expect(appCheckSetup({ VITE_RECAPTCHA_SITE_KEY: 'site-key' }, { dev: true, emulator: true })).toBeNull();
  });

  it('is off without a site key', () => {
    expect(appCheckSetup({}, { dev: false, emulator: false })).toBeNull();
  });

  it('passes a debug token only to local dev against a real project', () => {
    const env = { VITE_RECAPTCHA_SITE_KEY: 'site-key', VITE_APPCHECK_DEBUG_TOKEN: 'debug' };
    expect(appCheckSetup(env, { dev: true, emulator: false })).toEqual({ siteKey: 'site-key', debugToken: 'debug' });
    expect(appCheckSetup(env, { dev: false, emulator: false })).toEqual({ siteKey: 'site-key' });
  });
});
