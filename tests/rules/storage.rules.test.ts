import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';

const PLAYER = 'player-uid';
const SUBMISSION_A = 'submissions/esn-berlin/welcome-week/team-a/task-1';
const SUBMISSION_B = 'submissions/esn-berlin/welcome-week/team-b/task-1';
const photo = new Uint8Array([0xff, 0xd8, 0xff]);
const asJpeg = { contentType: 'image/jpeg' };
const PHOTO_TASKS = ['task-1', 'task-write-once', 'task-redo', 'task-kept', 'task-other', 'task-no-delete', 'task-photo-only'];

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-urban-rally',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
    storage: { rules: readFileSync('storage.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (ctx) => {
    // The tasks the uploads below are for: the rules check tenant, event and type (#169)
    await Promise.all(
      [...PHOTO_TASKS.map((id) => [id, 'PHOTO']), ['task-video', 'VIDEO'], ['task-gps', 'GPS'], ['task-quiz', 'QUIZ']].map(([id, type]) =>
        setDoc(doc(ctx.firestore(), `tasks/${id}`), { tenantId: 'esn-berlin', eventId: 'welcome-week', type }),
      ),
    );
    await setDoc(doc(ctx.firestore(), 'tasks/task-elsewhere'), { tenantId: 'esn-berlin', eventId: 'other-event', type: 'PHOTO' });
    await uploadBytes(ref(ctx.storage(), SUBMISSION_B), photo, asJpeg);
  });
});

const asPlayer = () => env.authenticatedContext(PLAYER, { teamId: 'team-a', tenantId: 'esn-berlin' }).storage();
const asOrganiser = () => env.authenticatedContext('organiser-uid', { staffTenantId: 'esn-berlin', staffRole: 'organiser' }).storage();
const asStranger = () => env.authenticatedContext('stranger-uid').storage();

describe('submission media', () => {
  test('a team can upload and read its own photo', async () => {
    const storage = asPlayer();
    await assertSucceeds(uploadBytes(ref(storage, SUBMISSION_A), photo, asJpeg));
    await assertSucceeds(getBytes(ref(storage, SUBMISSION_A)));
  });

  test("other signed-in users cannot download a team's media", async () => {
    await assertFails(getBytes(ref(asStranger(), SUBMISSION_B)));
    await assertFails(getBytes(ref(asPlayer(), SUBMISSION_B)));
  });

  test("a team cannot upload into another team's folder", async () => {
    await assertFails(uploadBytes(ref(asPlayer(), SUBMISSION_B), photo, asJpeg));
  });

  test("uploads must sit under the member's own tenant", async () => {
    const otherTenant = 'submissions/other-org/welcome-week/team-a/task-1';
    await assertFails(uploadBytes(ref(asPlayer(), otherTenant), photo, asJpeg));
  });

  test('a signed-in user without team claims cannot upload', async () => {
    await assertFails(uploadBytes(ref(asStranger(), SUBMISSION_A), photo, asJpeg));
  });

  test('a submitted file cannot be replaced or deleted', async () => {
    const storage = asPlayer();
    // Its own path: clearStorage between tests doesn't always finish first
    const path = 'submissions/esn-berlin/welcome-week/team-a/task-write-once';
    await assertSucceeds(uploadBytes(ref(storage, path), photo, asJpeg));
    await assertFails(uploadBytes(ref(storage, path), new Uint8Array([0xff, 0xd8, 0x00]), asJpeg));
    // assertFails doesn't recognise the emulator's delete error, so check the code
    await expect(deleteObject(ref(storage, path))).rejects.toMatchObject({ code: 'storage/unauthorized' });
  });

  test('non-media files are rejected', async () => {
    await assertFails(
      uploadBytes(ref(asPlayer(), SUBMISSION_A), photo, { contentType: 'text/html' })
    );
  });
});

// #169: an SVG can carry scripts, so it doesn't pass as a photo
describe('photo types', () => {
  test('an SVG is refused', async () => {
    await assertFails(uploadBytes(ref(asPlayer(), SUBMISSION_A), photo, { contentType: 'image/svg+xml' }));
  });
});

// #169: an upload must be for a real task of the team's event, of the kind it takes
describe('uploads fit the task', () => {
  const at = (taskId: string) => `submissions/esn-berlin/welcome-week/team-a/${taskId}`;
  const video = new Uint8Array([0x00, 0x00, 0x00, 0x18]);
  const asMp4 = { contentType: 'video/mp4' };

  test('an unknown task id is refused', async () => {
    await assertFails(uploadBytes(ref(asPlayer(), at('no-such-task')), photo, asJpeg));
  });

  test("a task of another event is refused under this event's path", async () => {
    await assertFails(uploadBytes(ref(asPlayer(), at('task-elsewhere')), photo, asJpeg));
  });

  test('a photo task takes a photo, not a video', async () => {
    await assertFails(uploadBytes(ref(asPlayer(), at('task-photo-only')), video, asMp4));
  });

  test('a video task takes a video, not a photo', async () => {
    await assertFails(uploadBytes(ref(asPlayer(), at('task-video')), photo, asJpeg));
    await assertSucceeds(uploadBytes(ref(asPlayer(), at('task-video')), video, asMp4));
  });

  test('a GPS task takes its check-in photo; a quiz takes no file', async () => {
    await assertSucceeds(uploadBytes(ref(asPlayer(), at('task-gps')), photo, asJpeg));
    await assertFails(uploadBytes(ref(asPlayer(), at('task-quiz')), photo, asJpeg));
  });
});

// #154: a rejected photo or video can be taken again, at the same path
describe('redo after a rejection', () => {
  const newPhoto = new Uint8Array([0xff, 0xd8, 0x01]);

  /** A team-a file at its own path, with submitTask's submission doc in the given status */
  async function submitted(taskId: string, status: string) {
    const path = `submissions/esn-berlin/welcome-week/team-a/${taskId}`;
    await env.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), path), photo, asJpeg);
      await setDoc(doc(ctx.firestore(), `submissions/team-a_${taskId}`), { teamId: 'team-a', taskId, tenantId: 'esn-berlin', status });
    });
    return path;
  }

  test('the team can replace a rejected photo, and staff see the new one', async () => {
    const path = await submitted('task-redo', 'rejected');
    await assertSucceeds(uploadBytes(ref(asPlayer(), path), newPhoto, asJpeg));
    expect(new Uint8Array(await getBytes(ref(asOrganiser(), path)))).toEqual(newPhoto);
  });

  test('an approved photo still cannot be replaced', async () => {
    const path = await submitted('task-kept', 'approved');
    await assertFails(uploadBytes(ref(asPlayer(), path), newPhoto, asJpeg));
  });

  test("another team cannot replace a team's rejected photo", async () => {
    const path = await submitted('task-other', 'rejected');
    const otherTeam = env.authenticatedContext('other-uid', { teamId: 'team-b', tenantId: 'esn-berlin' }).storage();
    await assertFails(uploadBytes(ref(otherTeam, path), newPhoto, asJpeg));
  });

  test('a rejected file still cannot be deleted', async () => {
    const path = await submitted('task-no-delete', 'rejected');
    await expect(deleteObject(ref(asPlayer(), path))).rejects.toMatchObject({ code: 'storage/unauthorized' });
  });
});
