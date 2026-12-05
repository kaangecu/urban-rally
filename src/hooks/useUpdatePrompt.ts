import { useRegisterSW } from 'virtual:pwa-register/react';

/**
 * Tells the app when a new version is waiting. The new service worker only
 * takes over when the player taps update, never in the middle of a task
 * (registerType 'prompt' in vite.config.ts).
 */
export function useUpdatePrompt() {
  const {
    needRefresh: [updateReady, setUpdateReady],
    updateServiceWorker,
  } = useRegisterSW();

  return {
    updateReady,
    update: () => updateServiceWorker(true),
    dismiss: () => setUpdateReady(false),
  };
}
