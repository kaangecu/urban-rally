import { describe, expect, it } from 'vitest';
import { scrubEvent, sentrySetup } from './monitoring';

describe('scrubEvent', () => {
  it('drops the user\'s email, name and IP but keeps the anonymous id', () => {
    const event = scrubEvent({ user: { id: 'uid-1', email: 'ada@example.org', username: 'Ada', ip_address: '1.2.3.4' } });
    expect(event.user).toEqual({ id: 'uid-1' });
  });

  it('masks email addresses anywhere in messages, exceptions and breadcrumbs', () => {
    const event = scrubEvent({
      message: 'Could not send link to ada@example.org',
      exception: { values: [{ type: 'Error', value: 'auth/invalid-email: bo.b+x@uni-berlin.de' }] },
      breadcrumbs: [{ message: 'sendEmailLink ada@example.org', data: { email: 'ada@example.org' } }],
    });
    const text = JSON.stringify(event);
    expect(text).not.toMatch(/example\.org|uni-berlin\.de/);
    expect(event.message).toBe('Could not send link to [email]');
  });

  it('drops display names and emails from extra and request data', () => {
    const event = scrubEvent({
      extra: { displayName: 'Ada Lovelace', email: 'ada@example.org', taskId: 'task-1' },
      request: { url: 'https://app.example/join/ABCD2345', data: { displayName: 'Ada', consentVersion: '2026-10' } },
    });
    expect(event.extra).toEqual({ taskId: 'task-1' });
    expect(event.request?.data).toEqual({ consentVersion: '2026-10' });
  });

  it('removes the join code from URLs, which would let anyone join the team', () => {
    const event = scrubEvent({ request: { url: 'https://app.example/join/ABCD2345?x=1' } });
    expect(event.request?.url).toBe('https://app.example/join/[code]?x=1');
  });

  it('removes the one-time code and the rest of an email sign-in link', () => {
    const link = 'https://app.example/?apiKey=AIzaX&oobCode=ONE-TIME&mode=signIn&continueUrl=https%3A%2F%2Fapp.example%2Fjoin%2FABCD2345&lang=en';
    const event = scrubEvent({ request: { url: link }, breadcrumbs: [{ category: 'navigation', data: { from: '/', to: link } }] });
    const text = JSON.stringify(event);
    expect(text).not.toMatch(/ONE-TIME|AIzaX|ABCD2345/);
    expect(event.request?.url).toContain('oobCode=[removed]');
  });

  it('drops console breadcrumbs, which can hold team objects and names', () => {
    const event = scrubEvent({
      breadcrumbs: [
        { category: 'console', message: 'TaskSubmission rendered {"teamName":"Owls"}' },
        { category: 'ui.click', message: 'button' },
      ],
    });
    expect(event.breadcrumbs).toEqual([{ category: 'ui.click', message: 'button' }]);
  });
});

describe('sentrySetup', () => {
  it('is off without a DSN and on the emulators', () => {
    expect(sentrySetup({}, 'production')).toBeNull();
    expect(sentrySetup({ VITE_SENTRY_DSN: 'https://k@o1.ingest.de.sentry.io/1', VITE_USE_EMULATOR: 'true' }, 'development')).toBeNull();
  });

  it('tags the environment and release', () => {
    expect(sentrySetup({ VITE_SENTRY_DSN: 'https://k@o1.ingest.de.sentry.io/1', VITE_RELEASE: 'abc123' }, 'staging')).toEqual({
      dsn: 'https://k@o1.ingest.de.sentry.io/1',
      environment: 'staging',
      release: 'abc123',
    });
  });
});
