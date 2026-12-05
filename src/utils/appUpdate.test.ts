import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadNewestApp } from './appUpdate';

function stubServiceWorker(registration: unknown) {
  const listeners: Record<string, () => void> = {};
  vi.stubGlobal('navigator', {
    serviceWorker: {
      getRegistration: async () => registration,
      addEventListener: (name: string, listener: () => void) => {
        listeners[name] = listener;
      },
    },
  });
  return listeners;
}

describe('loadNewestApp', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('activates a waiting service worker, then reloads when it takes over', async () => {
    const waiting = { postMessage: vi.fn() };
    const listeners = stubServiceWorker({ waiting, update: vi.fn() });
    const reload = vi.fn();

    await loadNewestApp(reload);

    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).not.toHaveBeenCalled();
    listeners.controllerchange();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('checks for a new version first when none is waiting', async () => {
    const registration = { waiting: null as unknown, update: vi.fn() };
    const waiting = { postMessage: vi.fn() };
    registration.update.mockImplementation(async () => {
      registration.waiting = waiting;
    });
    stubServiceWorker(registration);

    await loadNewestApp(vi.fn());

    expect(registration.update).toHaveBeenCalled();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  it('just reloads without a service worker', async () => {
    stubServiceWorker(undefined);
    const reload = vi.fn();
    await loadNewestApp(reload);
    expect(reload).toHaveBeenCalledOnce();
  });
});
