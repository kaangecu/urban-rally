/**
 * Client error reports (H5, #96). Sentry, EU region, only when a DSN is set.
 * Nothing that names a player leaves the device: emails, names, IPs and join
 * codes are removed in beforeSend.
 */
import * as Sentry from '@sentry/react';
import type { ErrorEvent, Event } from '@sentry/react';

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const JOIN_CODE = /\/join\/[A-Za-z0-9]+/g;
const PERSONAL_KEYS = new Set(['email', 'displayName', 'username', 'ip_address']);

function scrub(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(EMAIL, '[email]').replace(JOIN_CODE, '/join/[code]');
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).filter(([key]) => !PERSONAL_KEYS.has(key)).map(([key, inner]) => [key, scrub(inner)]),
    );
  }
  return value;
}

export function scrubEvent<T extends Event>(event: T): T {
  const { user, ...rest } = event;
  const clean = scrub(rest) as T;
  return user ? { ...clean, user: user.id ? { id: user.id } : {} } : clean;
}

export interface SentrySetup {
  dsn: string;
  environment: string;
  release?: string;
}

export function sentrySetup(env: Record<string, string | boolean | undefined>, mode: string): SentrySetup | null {
  const dsn = env.VITE_SENTRY_DSN;
  if (typeof dsn !== 'string' || !dsn || env.VITE_USE_EMULATOR === 'true') return null;
  const release = typeof env.VITE_RELEASE === 'string' && env.VITE_RELEASE ? env.VITE_RELEASE : undefined;
  return { dsn, environment: mode, ...(release && { release }) };
}

export function initMonitoring(): void {
  const setup = sentrySetup(import.meta.env, import.meta.env.MODE);
  if (!setup) return;
  Sentry.init({
    ...setup,
    beforeSend: (event: ErrorEvent) => scrubEvent(event),
  });
}
