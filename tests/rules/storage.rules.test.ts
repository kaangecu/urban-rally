import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';

const PLAYER = 'player-uid';
const SUBMISSION_A = 'submissions/esn-berlin/welcome-week/team-a/task-1';
const SUBMISSION_B = 'submissions/esn-berlin/welcome-week/team-b/task-1';
const photo = new Uint8Array([0xff, 0xd8, 0xff]);
const asJpeg = { contentType: 'image/jpeg' };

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
    await uploadBytes(ref(ctx.storage(), SUBMISSION_B), photo, asJpeg);
  });
});

const asPlayer = () => env.authenticatedContext(PLAYER, { teamId: 'team-a', tenantId: 'esn-berlin' }).storage();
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

describe('old uploads path', () => {
  test('a team member cannot write or read under uploads/', async () => {
    const path = 'uploads/esn-berlin/welcome-week/team-a/photo.jpg';
    await assertFails(uploadBytes(ref(asPlayer(), path), photo, asJpeg));
    await env.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), path), photo, asJpeg);
    });
    await assertFails(getBytes(ref(asPlayer(), path)));
  });
});
