import { describe, expect, it } from 'vitest';
import { EMULATOR_PROJECT, PROJECTS, buildNeedsFirebaseConfig, resolveFirebaseConfig } from './environment';

const webConfig = (projectId: string) => ({
  VITE_FIREBASE_API_KEY: 'key',
  VITE_FIREBASE_AUTH_DOMAIN: `${projectId}.firebaseapp.com`,
  VITE_FIREBASE_PROJECT_ID: projectId,
  VITE_FIREBASE_STORAGE_BUCKET: `${projectId}.appspot.com`,
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123',
  VITE_FIREBASE_APP_ID: '1:123:web:abc',
});

describe('resolveFirebaseConfig', () => {
  it('staging mode resolves the staging project', () => {
    expect(resolveFirebaseConfig(webConfig(PROJECTS.staging), 'staging').projectId).toBe(PROJECTS.staging);
  });

  it('production mode resolves the production project', () => {
    expect(resolveFirebaseConfig(webConfig(PROJECTS.production), 'production').projectId).toBe(PROJECTS.production);
  });

  it('refuses a staging build that points at production, and the other way round', () => {
    expect(() => resolveFirebaseConfig(webConfig(PROJECTS.production), 'staging')).toThrow(/staging/);
    expect(() => resolveFirebaseConfig(webConfig(PROJECTS.staging), 'production')).toThrow(/production/);
  });

  it('refuses a deploy build with a missing value', () => {
    const { VITE_FIREBASE_APP_ID: _missing, ...partial } = webConfig(PROJECTS.staging);
    expect(() => resolveFirebaseConfig(partial, 'staging')).toThrow(/VITE_FIREBASE_APP_ID/);
  });

  it('emulator mode never points at a real project, whatever .env says', () => {
    const config = resolveFirebaseConfig({ ...webConfig(PROJECTS.production), VITE_USE_EMULATOR: 'true' }, 'development');
    expect(config.projectId).toBe(EMULATOR_PROJECT);
    expect(config.storageBucket).toBe(`${EMULATOR_PROJECT}.appspot.com`);
  });

  it('emulator mode works with no .env at all', () => {
    expect(resolveFirebaseConfig({ VITE_USE_EMULATOR: 'true' }, 'development').projectId).toBe(EMULATOR_PROJECT);
  });

  it('a staging or production build ignores VITE_USE_EMULATOR', () => {
    const env = { ...webConfig(PROJECTS.staging), VITE_USE_EMULATOR: 'true' };
    expect(resolveFirebaseConfig(env, 'staging').projectId).toBe(PROJECTS.staging);
  });

  it('a deploy build checks the config even when it is empty, the plain CI build does not', () => {
    expect(buildNeedsFirebaseConfig('production', { DEPLOY: 'true' })).toBe(true);
    expect(buildNeedsFirebaseConfig('staging', {})).toBe(true);
    expect(buildNeedsFirebaseConfig('production', { VITE_FIREBASE_PROJECT_ID: PROJECTS.production })).toBe(true);
    expect(buildNeedsFirebaseConfig('production', {})).toBe(false);
  });
});
