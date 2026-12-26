// H4 (#95) acceptance criterion "Calls without a token are refused in
// staging": loads the compiled functions as a deploy does (lib/, built by
// test:rules), with ENFORCE_APP_CHECK as staging sets it, and calls them with
// no App Check token. Fails if index.ts stops passing enforceAppCheck on, or a
// callable turns it off. No emulator needed.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

type Handler = (req: unknown, res: unknown) => unknown;

function callWithoutAppCheck(fn: Handler): Promise<{ status?: number; body?: { error?: { message?: string; status?: string } } }> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const req = {
    method: 'POST',
    headers,
    body: { data: {} },
    header: (name: string) => headers[name.toLowerCase()],
    get: (name: string) => headers[name.toLowerCase()],
  };
  return new Promise((resolve) => {
    const out: { status?: number; body?: never } = {};
    const res = {
      status(code: number) { out.status = code; return res; },
      setHeader: () => res,
      getHeader: () => undefined,
      set: () => res,
      on: () => res,
      send(body: never) { out.body = body; resolve(out); },
      json(body: never) { out.body = body; resolve(out); },
      end() { resolve(out); },
    };
    fn(req, res);
  });
}

function loadFunctions(enforce: string): Record<string, Handler> {
  process.env.ENFORCE_APP_CHECK = enforce;
  delete process.env.FUNCTIONS_EMULATOR;
  process.env.GCLOUD_PROJECT ??= 'demo-urban-rally';
  const require = createRequire(import.meta.url);
  // Load the functions afresh, so each test sees its own setting
  for (const key of Object.keys(require.cache)) if (key.includes('/functions/lib/')) delete require.cache[key];
  return require('../lib/functions/src/index.js');
}

const CALLABLES = ['ping', 'joinTeam', 'leaveTeam', 'submitTask', 'addEmail', 'deleteMyData'];

describe('App Check on the deployed callables', () => {
  it('with ENFORCE_APP_CHECK=true, every callable refuses a call without a token', async () => {
    const functions = loadFunctions('true');
    for (const name of CALLABLES.filter((n) => n in functions)) {
      const response = await callWithoutAppCheck(functions[name]);
      expect(response.status, name).toBe(401);
      expect(response.body?.error?.message, name).toBe('Unauthenticated');
    }
  });

  it('with enforcement off, the same call reaches the function', async () => {
    const response = await callWithoutAppCheck(loadFunctions('false').ping);
    expect(response.body?.error?.message).not.toBe('Unauthenticated');
  });
});
