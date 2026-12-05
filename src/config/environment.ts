/**
 * Which Firebase project each build talks to (H1, #92). No Firebase or Vite
 * import, so vite.config.ts can run the same check at build time.
 *
 * - `vite build --mode staging` and `--mode production` must carry the web
 *   config of their own project (from CI variables or a local .env.<mode>).
 * - `VITE_USE_EMULATOR=true npm run dev` always uses the demo- project, which
 *   the emulators can never connect to a real service.
 */

export const PROJECTS = {
  staging: 'urban-rally-539bd',
  // Created by you in the console (docs/ops/environments.md)
  production: 'urban-rally-prod',
} as const;

export const EMULATOR_PROJECT = 'demo-urban-rally';

export interface WebConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

type Env = Record<string, string | boolean | undefined>;

const KEYS: Record<keyof WebConfig, string> = {
  apiKey: 'VITE_FIREBASE_API_KEY',
  authDomain: 'VITE_FIREBASE_AUTH_DOMAIN',
  projectId: 'VITE_FIREBASE_PROJECT_ID',
  storageBucket: 'VITE_FIREBASE_STORAGE_BUCKET',
  messagingSenderId: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
  appId: 'VITE_FIREBASE_APP_ID',
};

const isDeployMode = (mode: string): mode is keyof typeof PROJECTS => mode in PROJECTS;

/**
 * Whether a build must have a valid config for its mode. Deploy builds
 * (DEPLOY=true from deploy.yml, preview.yml and build:prod), staging builds
 * and any build given a project are checked; the plain CI build, which has
 * no Firebase config, is not.
 */
export function buildNeedsFirebaseConfig(mode: string, env: Env): boolean {
  return mode === 'staging' || env.DEPLOY === 'true' || !!env.VITE_FIREBASE_PROJECT_ID;
}

export function resolveFirebaseConfig(env: Env, mode: string): WebConfig {
  const config = Object.fromEntries(
    Object.entries(KEYS).map(([field, name]) => [field, typeof env[name] === 'string' ? (env[name] as string) : undefined]),
  ) as WebConfig;

  if (isDeployMode(mode)) {
    const missing = Object.values(KEYS).filter((name) => !env[name]);
    if (missing.length) throw new Error(`The ${mode} build is missing ${missing.join(', ')}.`);
    if (config.projectId !== PROJECTS[mode]) {
      throw new Error(`The ${mode} build points at "${config.projectId}", not "${PROJECTS[mode]}".`);
    }
    return config;
  }

  if (env.VITE_USE_EMULATOR === 'true') {
    return { ...config, apiKey: config.apiKey ?? 'demo-key', projectId: EMULATOR_PROJECT, storageBucket: `${EMULATOR_PROJECT}.appspot.com` };
  }
  return config;
}
