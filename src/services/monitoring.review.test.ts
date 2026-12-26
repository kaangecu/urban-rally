import { afterEach, describe, expect, it, vi } from 'vitest';
import { scrubEvent } from './monitoring';

// Review of #129: masking gaps and start-up errors that never reached Sentry
describe('scrubEvent (review of #129)', () => {
  it('masks a join code in an uppercase /JOIN/ link, which the router opens too', () => {
    const event = scrubEvent({ request: { url: 'https://app.example/JOIN/ABCD2345' } });
    expect(event.request?.url).not.toContain('ABCD2345');
  });

  it('drops a team object\'s accessCode', () => {
    const event = scrubEvent({ extra: { team: { id: 't1', accessCode: 'ABCD2345' } } });
    expect(JSON.stringify(event)).not.toContain('ABCD2345');
  });

  it('masks whole email addresses with umlauts, apostrophes and IDN domains', () => {
    const event = scrubEvent({ message: 'jürgen.müller@uni-berlin.de, o\'brien@x.de and ana@münchen.de' });
    expect(event.message).not.toMatch(/jürgen|müller|brien|ana@|münchen/);
  });
});

describe('reportError', () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock('./sentryInit');
    vi.unstubAllEnvs();
  });

  it('sends a caught start-up error once Sentry has loaded', async () => {
    const captureException = vi.fn();
    vi.doMock('./sentryInit', () => ({ init: vi.fn(), captureException }));
    vi.stubEnv('VITE_SENTRY_DSN', 'https://key@o0.ingest.de.sentry.io/1');
    const { initMonitoring, reportError } = await import('./monitoring');
    initMonitoring();
    const error = new Error('Firebase could not start');

    await reportError(error);

    expect(captureException).toHaveBeenCalledWith(error);
  });

  it('does nothing without a DSN', async () => {
    const captureException = vi.fn();
    vi.doMock('./sentryInit', () => ({ init: vi.fn(), captureException }));
    vi.stubEnv('VITE_SENTRY_DSN', '');
    const { initMonitoring, reportError } = await import('./monitoring');
    initMonitoring();

    await reportError(new Error('x'));

    expect(captureException).not.toHaveBeenCalled();
  });
});
