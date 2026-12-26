import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION, needsConsent } from './legal';

describe('needsConsent', () => {
  it('is false for a player who accepted the current texts', () => {
    expect(needsConsent(CONSENT_VERSION)).toBe(false);
  });

  it('asks again after a version bump', () => {
    expect(needsConsent('2026-10', '2027-01')).toBe(true);
  });

  it('asks a player with no recorded consent', () => {
    expect(needsConsent(undefined)).toBe(true);
  });
});
