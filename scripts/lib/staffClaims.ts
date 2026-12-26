/**
 * Claims for the staff grant script (E1, docs/specs/data-model.md). Pure
 * functions so they can be tested without Firebase.
 */

export type StaffRole = 'owner' | 'organiser';

export interface GrantArgs {
  email: string;
  tenantId: string;
  /** null removes the staff claims */
  role: StaffRole | null;
}

interface StaffUser {
  emailVerified: boolean;
  customClaims?: Record<string, unknown>;
}

function valueOf(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
}

export function parseGrantArgs(args: string[]): GrantArgs {
  const email = valueOf(args, '--email')?.trim().toLowerCase();
  const tenantId = valueOf(args, '--tenant')?.trim();
  if (!email) throw new Error('Pass --email <address of the staff account>.');
  if (!tenantId) throw new Error('Pass --tenant <tenant id>.');
  if (args.includes('--remove')) return { email, tenantId, role: null };
  // No default: owner is the strongest role, so it is never granted by accident
  const role = valueOf(args, '--role');
  if (role !== 'owner' && role !== 'organiser') throw new Error('Pass --role, which must be owner or organiser.');
  return { email, tenantId, role };
}

/**
 * The account's new claims: other claims are kept, the two staff claims are
 * set or removed. Only a verified email can be promoted, so an address
 * someone registered first without owning it can't become staff.
 */
export function staffClaimsFor(user: StaffUser, tenantId: string, role: StaffRole | null): Record<string, unknown> {
  const { staffTenantId, staffRole: _role, ...rest } = user.customClaims ?? {};
  if (staffTenantId && staffTenantId !== tenantId) {
    const fix = role === null ? `Pass --tenant ${String(staffTenantId)} to remove it.` : 'Remove that first with --remove.';
    throw new Error(`This account is staff of ${String(staffTenantId)}. ${fix}`);
  }
  if (role === null) return rest;
  if (!user.emailVerified) {
    throw new Error('This email is not verified. The person signs in once by email link first.');
  }
  return { ...rest, staffTenantId: tenantId, staffRole: role };
}
