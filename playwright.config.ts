import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Claude cloud sessions ship their own browser build, which doesn't match the
// one this Playwright version downloads (#172), so use it when it is there
const CLOUD_HEADLESS_SHELL = '/opt/pw-browsers/chromium_headless_shell';
const chromiumPath = process.env.PW_CHROMIUM_PATH ?? (existsSync(CLOUD_HEADLESS_SHELL) ? CLOUD_HEADLESS_SHELL : undefined);

/**
 * Smoke E2E (#138): Chromium only, against a built app in emulator mode on the
 * seeded emulators. Run with `npm run test:e2e:ci`, which starts the emulators
 * and seeds them first.
 */
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    // The built app registers a service worker; keep it out so every load hits the server
    serviceWorkers: 'block',
    trace: 'off',
    // No location permission: the map can only centre on the event, so a wrong or stale area shows up
    launchOptions: chromiumPath ? { executablePath: chromiumPath } : {},
  },
  projects: [{ name: 'chromium', use: { ...devices['Pixel 7'] } }],
  webServer: {
    // A development build (NODE_ENV=development): the app connects to the emulators only when import.meta.env.DEV is true
    command: 'NODE_ENV=development VITE_USE_EMULATOR=true vite build --mode development --outDir dist-e2e && vite preview --outDir dist-e2e --port 4173 --strictPort',
    url: 'http://localhost:4173',
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
  },
});
