/**
 * Loads the newest deployed app. With vite-plugin-pwa's prompt mode a plain
 * reload keeps the old service worker and bundle, so a player with an old
 * app would see "the terms have changed" again and again (I4). This asks the
 * service worker for the new version, activates it and reloads once it has
 * taken over, or after a few seconds if it never does.
 */
const TAKEOVER_TIMEOUT_MS = 8_000;

export async function loadNewestApp(reload: () => void = () => window.location.reload()): Promise<void> {
  const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
  if (!registration) return reload();

  if (!registration.waiting) {
    await registration.update().catch(() => undefined);
    const installing = registration.installing;
    if (installing) {
      await new Promise<void>((resolve) => {
        installing.addEventListener('statechange', () => {
          if (installing.state !== 'installing') resolve();
        });
      });
    }
  }
  if (!registration.waiting) return reload();
  // A page no worker controls (a hard reload) never gets controllerchange;
  // a plain reload loads the new worker's files there anyway
  if (navigator.serviceWorker.controller === null) return reload();

  let reloaded = false;
  const reloadOnce = () => {
    if (reloaded) return;
    reloaded = true;
    reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', reloadOnce, { once: true });
  setTimeout(reloadOnce, TAKEOVER_TIMEOUT_MS);
  registration.waiting.postMessage({ type: 'SKIP_WAITING' });
}
