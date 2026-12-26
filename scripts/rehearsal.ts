/**
 * Event rehearsal (I5, #102): N teams join with real codes and work through
 * the event's tasks for M minutes, the way the app does: joinTeam, then per
 * task an upload (photo/video), submitTask, and a re-read of the team and
 * the leaderboard. Prints p50/p95 per call, errors and a rough cost.
 *
 *   Emulator: npm run emulators, npm run seed:emulator, then
 *     REHEARSAL_EMULATOR=true npm run rehearsal -- --codes codes.txt --minutes 2
 *   Staging (writes real data; asks you to type the project ID):
 *     npm run rehearsal -- --codes codes.txt --teams 50 --minutes 120
 *     with the VITE_FIREBASE_* values of staging in the environment and
 *     APPCHECK_DEBUG_TOKEN (a debug token registered in App Check).
 *
 * Before a staging run: every phone signs up a new anonymous account, so 50
 * teams x 4 phones make 200 sign-ups from this machine in the first 12
 * minutes. Firebase Auth limits sign-ups per IP (Authentication > Settings >
 * Sign-up quota, 100 an hour by default): raise it for the rehearsal window,
 * or use fewer phones per team. A refused sign-up counts as an error.
 *
 * codes.txt: one join code per line, for example from createTeams (F4).
 * --players-per-team (default 4): one phone submits, the others join the
 * same team and keep the app's live team and leaderboard listeners open, so
 * reads scale the way a real event does.
 * Quiz answers are private. On the emulators they are read with the rules
 * bypass, so quizzes are answered right and score; on staging quiz tasks get
 * a wrong answer (the call costs about the same, the scoring write is skipped).
 *
 * Clean-up on staging: run the rehearsal in its own event (create it and its
 * teams with createTeams), then delete what it left behind:
 *   npx firebase firestore:delete --project urban-rally-539bd -r teams/<id>   (each team in codes.txt)
 *   npx firebase firestore:delete --project urban-rally-539bd -r leaderboard/<eventId>
 *   gcloud storage rm -r gs://<bucket>/submissions/<tenantId>/<eventId>/
 * and the submissions with that eventId in the console. Or leave it: the
 * nightly retention run deletes media after 30 days and players after 90.
 */

import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { deleteApp, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import { CustomProvider, initializeAppCheck } from 'firebase/app-check';
import { connectAuthEmulator, getAuth, getIdToken, getIdTokenResult, signInAnonymously } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, onSnapshot, query, Timestamp, where, type Firestore, type QueryDocumentSnapshot } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { connectStorageEmulator, getStorage, ref, uploadBytes } from 'firebase/storage';
import { DEFAULT_PRICES, estimateCost, isFullRun, isOpen, missedTargets, summarise, type Sample } from './lib/rehearsalStats';

const EMULATOR = process.env.REHEARSAL_EMULATOR === 'true';
const MEDIA_BYTES = 150 * 1024; // a compressed phone photo (appConfig.maxImageSize is 200 KB)

function arg(name: string, fallback?: string): string {
  const index = process.argv.indexOf(`--${name}`);
  const value = index === -1 ? fallback : process.argv[index + 1];
  if (value === undefined) throw new Error(`Pass --${name}.`);
  return value;
}

const codes = readFileSync(arg('codes'), 'utf8').split(/\s+/).filter(Boolean);
const teamCount = Math.min(Number(arg('teams', String(codes.length))), codes.length);
const minutes = Number(arg('minutes', '120'));
const playersPerTeam = Math.max(1, Number(arg('players-per-team', '4')));

const config: FirebaseOptions = EMULATOR
  ? { apiKey: 'demo-key', projectId: 'demo-urban-rally', storageBucket: 'demo-urban-rally.appspot.com', appId: '1:1:web:1' }
  : {
      apiKey: process.env.VITE_FIREBASE_API_KEY,
      authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: process.env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET,
      appId: process.env.VITE_FIREBASE_APP_ID,
    };

const samples: Sample[] = [];
const usage = { invocations: 0, reads: 0, writes: 0, uploadedGb: 0 };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// The app reads the task list again on a reload; a team here does so this often
const TASK_REFRESH_MS = 10 * 60_000;

/** A failure outside timed() (sign-in, token, a read, a listener) still counts as an error. */
function failed(name: string, error: unknown) {
  samples.push({ name, ms: 0, ok: false });
  if (samples.filter((sample) => !sample.ok).length <= 5) console.warn(`⚠️  ${name}: ${(error as Error).message}`);
}

async function timed<T>(name: string, run: () => Promise<T>): Promise<T | undefined> {
  const start = performance.now();
  try {
    const result = await run();
    samples.push({ name, ms: Math.round(performance.now() - start), ok: true });
    return result;
  } catch (error) {
    samples.push({ name, ms: Math.round(performance.now() - start), ok: false });
    if (samples.filter((sample) => !sample.ok).length <= 5) console.warn(`⚠️  ${name}: ${(error as Error).message}`);
    return undefined;
  }
}

/** App Check token for the staging app, from a registered debug token. */
async function appCheckToken(): Promise<{ token: string; expireTimeMillis: number }> {
  const response = await fetch(
    `https://firebaseappcheck.googleapis.com/v1/projects/${config.projectId}/apps/${config.appId}:exchangeDebugToken?key=${config.apiKey}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ debugToken: process.env.APPCHECK_DEBUG_TOKEN }) },
  );
  if (!response.ok) throw new Error(`App Check debug token refused: ${response.status}`);
  const { token, ttl } = (await response.json()) as { token: string; ttl: string };
  return { token, expireTimeMillis: Date.now() + parseFloat(ttl) * 1000 };
}

function connect(app: FirebaseApp) {
  const auth = getAuth(app);
  const db = getFirestore(app);
  const functions = getFunctions(app, 'europe-west3');
  const storage = getStorage(app);
  if (EMULATOR) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
    connectStorageEmulator(storage, '127.0.0.1', 9199);
  } else if (process.env.APPCHECK_DEBUG_TOKEN) {
    initializeAppCheck(app, { provider: new CustomProvider({ getToken: appCheckToken }), isTokenAutoRefreshEnabled: true });
  }
  return { auth, db, functions, storage };
}

/** Emulator only: the quiz answer, read past the rules with the emulator's owner token. */
async function quizAnswer(taskId: string): Promise<string> {
  if (!EMULATOR) return 'rehearsal';
  const response = await fetch(
    `http://127.0.0.1:8080/v1/projects/${config.projectId}/databases/(default)/documents/tasks/${taskId}/private/answer`,
    { headers: { Authorization: 'Bearer owner' } },
  );
  const { fields } = (await response.json()) as { fields?: { quizCorrectAnswer?: Record<string, string> } };
  const value = fields?.quizCorrectAnswer;
  return value ? String(Object.values(value)[0]) : 'rehearsal';
}

/**
 * A teammate's phone: joins the same team and keeps the team and
 * leaderboard listeners the app keeps open. Every score is a read for each.
 */
async function watchTeam(index: number, player: number, code: string, endAt: number) {
  const app = initializeApp(config, `team-${index}-player-${player}`);
  const { auth, db, functions } = connect(app);
  await signInAnonymously(auth);
  const joined = await timed('joinTeam', () =>
    httpsCallable(functions, 'joinTeam')({ code, displayName: `Rehearsal ${index + 1}.${player}`, consentVersion: process.env.CONSENT_VERSION ?? '2026-10' }),
  );
  usage.invocations++;
  usage.reads += 5;
  usage.writes += 3;
  if (!joined) return deleteApp(app);
  const { teamId, eventId } = joined.data as { teamId: string; eventId: string };
  await getIdToken(auth.currentUser!, true);
  const stopTeam = onSnapshot(doc(db, 'teams', teamId), () => { usage.reads += 1; }, (error) => failed('team listener', error));
  const stopBoard = onSnapshot(
    collection(db, 'leaderboard', eventId, 'entries'),
    (snap) => { usage.reads += snap.docChanges().length; },
    (error) => failed('leaderboard listener', error),
  );
  await sleep(Math.max(0, endAt - Date.now()));
  stopTeam();
  stopBoard();
  await deleteApp(app);
}

/**
 * Same query as the app (getTasksByEvent): the rules only return unlocked
 * tasks of this event, so the query says so. A minute's margin covers a
 * clock that runs a little fast; a permission-denied gets one retry with
 * 15 minutes, as in the app.
 */
async function unlockedTasks(db: Firestore, tenantId: string, eventId: string): Promise<QueryDocumentSnapshot[]> {
  const unlockedBy = (marginMs: number) => query(
    collection(db, 'tasks'),
    where('tenantId', '==', tenantId),
    where('eventId', '==', eventId),
    where('isActive', '==', true),
    where('unlockAt', '<=', Timestamp.fromMillis(Date.now() - marginMs)),
  );
  try {
    return (await getDocs(unlockedBy(60_000))).docs;
  } catch (error) {
    if ((error as { code?: string }).code !== 'permission-denied') throw error;
    return (await getDocs(unlockedBy(15 * 60_000))).docs;
  }
}

async function playTeam(index: number, code: string, endAt: number) {
  const app = initializeApp(config, `team-${index}`);
  const { auth, db, functions, storage } = connect(app);
  const { user } = await signInAnonymously(auth);
  const joined = await timed('joinTeam', () =>
    httpsCallable(functions, 'joinTeam')({ code, displayName: `Rehearsal ${index + 1}`, consentVersion: process.env.CONSENT_VERSION ?? '2026-10' }),
  );
  usage.invocations++;
  usage.reads += 5;
  usage.writes += 3;
  if (!joined) return deleteApp(app);
  await getIdToken(user, true);

  const { claims } = await getIdTokenResult(user);
  const teamId = claims.teamId as string;
  const team = await getDoc(doc(db, 'teams', teamId));
  const eventId = team.get('eventId') as string;
  const answers = new Map<string, string>();
  const played = new Set<string>();
  let tasks: QueryDocumentSnapshot[] = [];
  let event: Parameters<typeof isOpen>[0];
  let refreshedAt = 0;

  while (Date.now() < endAt) {
    // Read the unlocked tasks and the event again now and then, as the app
    // does on a reload, so tasks that unlock during the run are played too
    if (Date.now() - refreshedAt > TASK_REFRESH_MS || tasks.every((task) => played.has(task.id))) {
      tasks = await unlockedTasks(db, claims.tenantId as string, eventId);
      event = (await getDoc(doc(db, 'events', eventId))).data() as Parameters<typeof isOpen>[0];
      usage.reads += 1 + tasks.length;
      refreshedAt = Date.now();
      for (const task of tasks) {
        if (task.get('type') === 'QUIZ' && !answers.has(task.id)) answers.set(task.id, await quizAnswer(task.id));
      }
    }
    const left = tasks.filter((task) => !played.has(task.id));
    if (!left.length) {
      // Nothing to play until the next read of the task list
      await sleep(Math.min(TASK_REFRESH_MS, Math.max(0, endAt - Date.now())));
      refreshedAt = 0;
      continue;
    }
    // Spread this team's tasks over the rest of the run, in a random order
    const gap = Math.max(0, (endAt - Date.now()) / left.length);
    await sleep(gap * (0.5 + Math.random()));
    if (Date.now() > endAt) break;
    const task = left[Math.floor(Math.random() * left.length)];
    played.add(task.id);
    // An expired task or a paused or ended event is the schedule, not a fault: skip it
    if (!isOpen(event, task.data(), new Date())) continue;

    const { type, coordinates } = task.data() as { type: string; coordinates?: { lat: number; lng: number } };
    if (type === 'PHOTO' || type === 'VIDEO') {
      const path = `submissions/${claims.tenantId}/${eventId}/${teamId}/${task.id}`;
      const bytes = new Uint8Array(MEDIA_BYTES);
      bytes.set([0xff, 0xd8, 0xff]);
      await timed('upload', () => uploadBytes(ref(storage, path), bytes, { contentType: type === 'PHOTO' ? 'image/jpeg' : 'video/mp4' }));
      usage.uploadedGb += MEDIA_BYTES / 1024 ** 3;
    }
    const position = coordinates ?? { lat: 52.52, lng: 13.405 };
    await timed('submitTask', () =>
      httpsCallable(functions, 'submitTask')({
        taskId: task.id,
        ...(type === 'QUIZ' && { answer: answers.get(task.id) }),
        location: { ...position, accuracy: 15 },
      }),
    );
    // The app re-reads the team and shows the leaderboard
    const board = await timed('leaderboard', () => getDocs(collection(db, 'leaderboard', eventId, 'entries')));
    await timed('team read', () => getDoc(doc(db, 'teams', teamId)));
    usage.invocations++;
    usage.reads += 6 + (board?.size ?? 0);
    usage.writes += 3;
  }
  await deleteApp(app);
}

async function main() {
  if (!EMULATOR) {
    if (!config.projectId) throw new Error('Set the VITE_FIREBASE_* values of staging, or REHEARSAL_EMULATOR=true.');
    if (!process.stdin.isTTY) throw new Error('Refusing to write to a real project without an interactive terminal.');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`This writes test data to the REAL project. Type "${config.projectId}" to continue: `);
    rl.close();
    if (answer.trim() !== config.projectId) throw new Error('Cancelled.');
  }

  console.log(`▶︎ ${teamCount} teams of ${playersPerTeam} phones for ${minutes} min on ${EMULATOR ? 'the emulators' : config.projectId}`);
  const started = Date.now();
  const endAt = started + minutes * 60_000;
  // Teams arrive over the first tenth of the run, like at a real start
  await Promise.all(
    codes.slice(0, teamCount).map(async (code, index) => {
      await sleep(Math.random() * minutes * 6_000);
      const phones = [
        playTeam(index, code, endAt),
        ...Array.from({ length: playersPerTeam - 1 }, (_, player) => watchTeam(index, player + 2, code, endAt)),
      ];
      // A phone that fails outside timed() (sign-in, token, a read) is an error too
      await Promise.all(phones.map((phone) => phone.catch((error) => failed(`team ${index + 1}`, error))));
    }),
  );

  const report = summarise(samples);
  console.log(`\nDone in ${Math.round((Date.now() - started) / 1000)} s\n`);
  console.table(report);
  console.log('Estimated usage:', { ...usage, uploadedGb: Number(usage.uploadedGb.toFixed(3)) });
  const cost = estimateCost(usage, DEFAULT_PRICES);
  console.log(`Estimated cost: $${cost.toFixed(4)} (list prices for calls, reads, writes and storage; compute time, including warm instances from RUSH_MIN_INSTANCES, is not included: check the billing report)`);
  // The cost target is for a full run: 50 teams for 120 minutes
  const fullRun = isFullRun(teamCount, minutes);
  if (!fullRun) console.log('Cost not judged: the $1 target needs a run of at least 50 teams for 120 minutes.');
  const missed = missedTargets(report, fullRun ? cost : 0);
  console.log(missed.length ? `\nMissed targets:\n- ${missed.join('\n- ')}` : '\nAll targets met');
  process.exit(missed.length ? 1 : 0);
}

main().catch((error) => {
  console.error(`❌ ${(error as Error).message}`);
  process.exit(1);
});
