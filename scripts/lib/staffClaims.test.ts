import { describe, expect, it } from 'vitest';
import { parseGrantArgs, staffClaimsFor } from './staffClaims';

describe('parseGrantArgs', () => {
  it('reads email, tenant and role', () => {
    expect(parseGrantArgs(['--email', 'Kim@Example.org', '--tenant', 'esn-berlin', '--role', 'organiser'])).toEqual({
      email: 'kim@example.org',
      tenantId: 'esn-berlin',
      role: 'organiser',
    });
  });

  it('needs --role, so owner is never granted by accident', () => {
    expect(() => parseGrantArgs(['--email', 'a@b.de', '--tenant', 'esn-berlin'])).toThrow(/Pass --role/);
  });

  it('reads --remove with no role', () => {
    expect(parseGrantArgs(['--email', 'a@b.de', '--tenant', 'esn-berlin', '--remove']).role).toBeNull();
  });

  it('refuses any other role, so nobody can grant superadmin', () => {
    expect(() => parseGrantArgs(['--email', 'a@b.de', '--tenant', 'x', '--role', 'superadmin'])).toThrow(/owner or organiser/);
  });

  it('needs an email and a tenant', () => {
    expect(() => parseGrantArgs(['--tenant', 'esn-berlin'])).toThrow(/--email/);
    expect(() => parseGrantArgs(['--email', 'a@b.de'])).toThrow(/--tenant/);
  });
});

describe('staffClaimsFor', () => {
  const verified = { emailVerified: true, customClaims: {} };

  it('sets the two staff claims', () => {
    expect(staffClaimsFor(verified, 'esn-berlin', 'owner')).toEqual({ staffTenantId: 'esn-berlin', staffRole: 'owner' });
  });

  it('keeps other claims, such as a team the person plays on', () => {
    const user = { emailVerified: true, customClaims: { teamId: 't1', tenantId: 'esn-berlin' } };
    expect(staffClaimsFor(user, 'esn-berlin', 'organiser')).toEqual({
      teamId: 't1',
      tenantId: 'esn-berlin',
      staffTenantId: 'esn-berlin',
      staffRole: 'organiser',
    });
  });

  it('removes only the staff claims', () => {
    const user = { emailVerified: true, customClaims: { teamId: 't1', staffTenantId: 'esn-berlin', staffRole: 'owner' } };
    expect(staffClaimsFor(user, 'esn-berlin', null)).toEqual({ teamId: 't1' });
  });

  it('refuses to remove staff of another tenant', () => {
    const user = { emailVerified: true, customClaims: { staffTenantId: 'other-org', staffRole: 'owner' } };
    expect(() => staffClaimsFor(user, 'esn-berlin', null)).toThrow(/other-org/);
  });

  it('refuses an unverified email, so a pre-registered address cannot be promoted', () => {
    expect(() => staffClaimsFor({ emailVerified: false, customClaims: {} }, 'esn-berlin', 'owner')).toThrow(/verified/);
  });

  it('refuses to move staff of one tenant to another silently', () => {
    const user = { emailVerified: true, customClaims: { staffTenantId: 'other-org', staffRole: 'owner' } };
    expect(() => staffClaimsFor(user, 'esn-berlin', 'owner')).toThrow(/other-org/);
  });
});
