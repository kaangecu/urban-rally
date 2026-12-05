/**
 * Makes an existing account staff of one tenant, or removes it (E1).
 * The person signs in once by email link first, so the email is verified.
 *
 *   npm run grant-staff -- --email kim@example.org --tenant esn-berlin [--role owner|organiser]
 *   npm run grant-staff -- --email kim@example.org --tenant esn-berlin --remove
 *
 * Emulator: set FIREBASE_AUTH_EMULATOR_HOST (npm run emulators). Real project:
 * `gcloud auth application-default login`, then type the project ID when asked.
 * Old sessions are revoked, so the new claims apply on the next token refresh.
 */

import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createInterface } from 'readline/promises';
import { parseGrantArgs, staffClaimsFor } from './lib/staffClaims';

const projectId = process.env.FIREBASE_PROJECT_ID ?? process.env.GCLOUD_PROJECT;
const usingEmulator = Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST);

async function confirmRealProject(id: string) {
  // Agents run without a TTY, so they can only reach the emulator
  if (!process.stdin.isTTY) throw new Error('Refusing to change the real project without an interactive terminal.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`This changes accounts in the REAL project. Type "${id}" to continue: `);
  rl.close();
  if (answer.trim() !== id) throw new Error('Cancelled.');
}

try {
  const { email, tenantId, role } = parseGrantArgs(process.argv.slice(2));
  if (!projectId) throw new Error('Set FIREBASE_PROJECT_ID (demo-urban-rally for the emulator).');
  if (!usingEmulator) await confirmRealProject(projectId);

  const app = initializeApp(usingEmulator ? { projectId } : { projectId, credential: applicationDefault() });
  const auth = getAuth(app);
  const user = await auth.getUserByEmail(email);
  await auth.setCustomUserClaims(user.uid, staffClaimsFor(user, tenantId, role));
  await auth.revokeRefreshTokens(user.uid);
  console.log(role ? `✅ ${email} is now ${role} of ${tenantId}.` : `✅ ${email} is no longer staff of ${tenantId}.`);
} catch (error) {
  console.error(`❌ ${(error as Error).message}`);
  process.exit(1);
}
