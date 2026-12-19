// H4 (#95): App Check enforcement on callables is switched per project by
// ENFORCE_APP_CHECK in functions/.env.<projectId>. No emulator needed.
import { describe, expect, it } from 'vitest';
import { enforceAppCheck } from '../src/appCheck';

describe('enforceAppCheck', () => {
  it('is on when the project turns it on', () => {
    expect(enforceAppCheck({ ENFORCE_APP_CHECK: 'true' })).toBe(true);
  });

  it('is off by default and for anything but "true"', () => {
    expect(enforceAppCheck({})).toBe(false);
    expect(enforceAppCheck({ ENFORCE_APP_CHECK: 'yes' })).toBe(false);
  });

  it('is never on in the emulator, so local runs keep working', () => {
    expect(enforceAppCheck({ ENFORCE_APP_CHECK: 'true', FUNCTIONS_EMULATOR: 'true' })).toBe(false);
  });
});

describe('committed project settings', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

  it('staging refuses calls without an App Check token', () => {
    expect(read('.env.urban-rally-539bd')).toMatch(/^ENFORCE_APP_CHECK=true$/m);
  });

  it('production starts without enforcement, until a week of metrics', () => {
    expect(read('.env.urban-rally-prod')).toMatch(/^ENFORCE_APP_CHECK=false$/m);
  });
});
