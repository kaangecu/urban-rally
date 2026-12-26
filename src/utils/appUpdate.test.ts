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

describe('loadNewestApp without a controlling service worker (review of #124)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reloads at once when no service worker controls the page, as after a hard reload', async () => {
    const waiting = { postMessage: vi.fn() };
    stubServiceWorker({ waiting, update: vi.fn() });
    (navigator.serviceWorker as unknown as { controller: null }).controller = null;
    const reload = vi.fn();

    await loadNewestApp(reload);

    expect(reload).toHaveBeenCalledOnce();
  });

  it('reloads anyway when the new worker never takes over', async () => {
    vi.useFakeTimers();
    const waiting = { postMessage: vi.fn() };
    stubServiceWorker({ waiting, update: vi.fn() });
    const reload = vi.fn();

    await loadNewestApp(reload);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(reload).toHaveBeenCalledOnce();
  });
});
