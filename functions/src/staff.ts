import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';

/**
 * Throws unless the caller is staff (owner or organiser) of this tenant,
 * from the E1 claims. Callers look the tenant up from the document they
 * change, never from the request.
 */
export function requireStaff(request: CallableRequest<unknown>, tenantId: string | undefined): void {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { staffTenantId, staffRole } = request.auth.token as { staffTenantId?: unknown; staffRole?: unknown };
  const isStaff = (staffRole === 'owner' || staffRole === 'organiser') && staffTenantId === tenantId;
  if (!tenantId || !isStaff) throw new HttpsError('permission-denied', 'Only organisers of this event can do this.');
}

/** Same as requireStaff, for the first check before any read. */
export function requireAnyStaff(request: CallableRequest<unknown>): void {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { staffRole } = request.auth.token as { staffRole?: unknown };
  if (staffRole !== 'owner' && staffRole !== 'organiser') {
    throw new HttpsError('permission-denied', 'Only organisers of this event can do this.');
  }
}

export const isDocId = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,128}$/.test(value);
