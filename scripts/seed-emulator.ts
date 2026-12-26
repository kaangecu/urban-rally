/**
 * Seeds the local emulators with one playable game: a tenant, an event,
 * 8 tasks (2 of each v1 type; quiz answers under tasks/{id}/private/answer),
 * 6 teams with random join codes and one organiser. Wipes the emulator data
 * first, so it can be run again.
 *
 * Usage: `npm run emulators`, then `npm run seed:emulator` in a second terminal.
 * Refuses to run unless both emulator hosts are set (see emulatorGuard.ts).
 */

import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { taskConverter, teamConverter } from '../shared/converters';
import { assertEmulatorOnly } from './lib/emulatorGuard';
import { buildSeed, EVENT_ID, TENANT_ID } from './lib/seedData';

const PROJECT_ID = 'demo-urban-rally';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const ORGANISER_EMAIL = 'organiser@example.com';

try {
  assertEmulatorOnly(process.env, PROJECT_ID);
} catch (error) {
  console.error(`❌ ${(error as Error).message}`);
  process.exit(1);
}

const app = initializeApp({ projectId: PROJECT_ID });
const db = getFirestore(app);
const auth = getAuth(app);

const { tenant, event, tasks, answers, teams, secondEvent, secondTasks, secondTeam } = buildSeed(new Date());

/** Emulator-only endpoints that delete every document and every user. */
async function wipeEmulators() {
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const wipes = [
    `http://${firestoreHost}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    `http://${authHost}/emulator/v1/projects/${PROJECT_ID}/accounts`,
  ];
  for (const url of wipes) {
    const response = await fetch(url, { method: 'DELETE' });
    if (!response.ok) throw new Error(`Could not reset ${url}: ${response.status}. Are the emulators running?`);
  }
}

async function seed() {
  await wipeEmulators();

  const batch = db.batch();
  batch.set(db.doc(`tenants/${TENANT_ID}`), tenant);
  batch.set(db.doc(`events/${EVENT_ID}`), event);
  for (const task of tasks) batch.set(db.doc(`tasks/${task.id}`), taskConverter.toFirestore(task));
  for (const [taskId, answer] of Object.entries(answers)) batch.set(db.doc(`tasks/${taskId}/private/answer`), answer);
  for (const team of teams) batch.set(db.doc(`teams/${team.id}`), teamConverter.toFirestore(team));
  const { id: secondEventId, ...secondEventData } = secondEvent;
  batch.set(db.doc(`events/${secondEventId}`), secondEventData);
  for (const task of secondTasks) batch.set(db.doc(`tasks/${task.id}`), taskConverter.toFirestore(task));
  batch.set(db.doc(`teams/${secondTeam.id}`), teamConverter.toFirestore(secondTeam));
  await batch.commit();

  const organiser = await auth.createUser({ email: ORGANISER_EMAIL, emailVerified: true });
  await auth.setCustomUserClaims(organiser.uid, { staffTenantId: TENANT_ID, staffRole: 'owner' });

  console.log(`✅ Seeded ${PROJECT_ID}: tenant ${TENANT_ID}, event ${EVENT_ID}, ${tasks.length} tasks`);
  console.log(`   Organiser (owner): ${ORGANISER_EMAIL}\n`);
  console.log('   Join links:');
  for (const team of [...teams, secondTeam]) {
    console.log(`   ${(team.teamName ?? '').padEnd(16)} ${team.accessCode}  ${APP_URL}/join/${team.accessCode}`);
  }
}

seed().catch((error) => {
  console.error('❌ Seeding failed:', error);
  process.exit(1);
});
