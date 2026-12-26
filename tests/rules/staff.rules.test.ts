// Staff roles (E1, #81): staff claims { staffTenantId, staffRole } from the
// grant script. Staff of one tenant get nothing in another, and a player
// token never passes isStaff.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, test } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getBytes, ref, uploadBytes } from 'firebase/storage';

const TENANT = 'esn-berlin';
const OTHER = 'other-org';
// Not task-1: storage.rules.test uploads there, and write-once media refuses a
// second upload when clearStorage hasn't removed this file yet
const MEDIA = `submissions/${TENANT}/welcome-week/team-a/task-staff`;
const OTHER_MEDIA = `submissions/${OTHER}/other-event/team-x/other-task`;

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
    const db = ctx.firestore();
    const docs: Record<string, Record<string, unknown>> = {
      [`tenants/${TENANT}`]: { tenantId: TENANT, name: 'ESN Berlin', primaryColor: '#000000', isActive: true },
      [`tenants/${OTHER}`]: { tenantId: OTHER, name: 'Other Org', primaryColor: '#000000', isActive: true },
      'events/welcome-week': { tenantId: TENANT, name: 'Welcome Week' },
      'events/other-event': { tenantId: OTHER, name: 'Other' },
      'tasks/task-1': { tenantId: TENANT, eventId: 'welcome-week', title: 'Task' },
      'tasks/task-1/private/answer': { quizCorrectAnswer: 'Spree' },
      'tasks/other-task': { tenantId: OTHER, eventId: 'other-event', title: 'Other' },
      'tasks/other-task/private/answer': { quizCorrectAnswer: 'Elbe' },
      'teams/team-a': { tenantId: TENANT, eventId: 'welcome-week', accessCode: 'TEAMA234', teamName: 'A', score: 10, completedTaskIds: [], isActive: true },
      'teams/team-a/members/player-uid': { tenantId: TENANT, teamId: 'team-a', displayName: 'Ada' },
      'teams/team-x': { tenantId: OTHER, eventId: 'other-event', accessCode: 'TEAMX234', teamName: 'X', score: 0, completedTaskIds: [], isActive: true },
      'teams/team-x/members/other-player': { tenantId: OTHER, teamId: 'team-x', displayName: 'Xi' },
      'submissions/team-a_task-1': { tenantId: TENANT, eventId: 'welcome-week', teamId: 'team-a', taskId: 'task-1', status: 'approved', pointsAwarded: 10 },
      'submissions/team-x_other-task': { tenantId: OTHER, eventId: 'other-event', teamId: 'team-x', taskId: 'other-task', status: 'approved', pointsAwarded: 5 },
    };
    for (const [path, data] of Object.entries(docs)) await setDoc(doc(db, path), data);
    const photo = new Uint8Array([0xff, 0xd8, 0xff]);
    await uploadBytes(ref(ctx.storage(), MEDIA), photo, { contentType: 'image/jpeg' });
    await uploadBytes(ref(ctx.storage(), OTHER_MEDIA), photo, { contentType: 'image/jpeg' });
  });
});

const as = (uid: string, claims: Record<string, unknown>) => env.authenticatedContext(uid, claims);
const owner = () => as('owner-uid', { staffTenantId: TENANT, staffRole: 'owner' });
const organiser = () => as('organiser-uid', { staffTenantId: TENANT, staffRole: 'organiser' });
const otherStaff = () => as('other-owner', { staffTenantId: OTHER, staffRole: 'owner' });
const player = () => as('player-uid', { teamId: 'team-a', tenantId: TENANT });
// A token with a staff tenant but a role that isn't one of the two
const badRole = () => as('bad-role', { staffTenantId: TENANT, staffRole: 'superadmin' });
// Player claims plus a staffTenantId: only a staffRole makes staff
const playerWithTenant = () => as('sneaky', { teamId: 'team-a', tenantId: TENANT, staffTenantId: TENANT });

const newEvent = (tenantId = TENANT) => ({ tenantId, name: 'Night Rally', isActive: false });
const newTask = (tenantId = TENANT) => ({ tenantId, eventId: 'welcome-week', title: 'New', points: 10 });

describe('events and tasks', () => {
  test('owners and organisers create, edit and delete events of their tenant', async () => {
    for (const staff of [owner(), organiser()]) {
      const db = staff.firestore();
      await assertSucceeds(setDoc(doc(db, 'events/night'), newEvent()));
      await assertSucceeds(updateDoc(doc(db, 'events/night'), { name: 'Late Rally' }));
      await assertSucceeds(deleteDoc(doc(db, 'events/night')));
    }
  });

  test('owners and organisers create, edit and delete tasks of their tenant', async () => {
    for (const staff of [owner(), organiser()]) {
      const db = staff.firestore();
      await assertSucceeds(setDoc(doc(db, 'tasks/new'), newTask()));
      await assertSucceeds(updateDoc(doc(db, 'tasks/new'), { points: 20 }));
      await assertSucceeds(deleteDoc(doc(db, 'tasks/new')));
    }
  });

  test('staff read tasks of their tenant, including inactive ones', async () => {
    await assertSucceeds(getDoc(doc(organiser().firestore(), 'tasks/task-1')));
    await assertSucceeds(getDocs(query(collection(organiser().firestore(), 'tasks'), where('tenantId', '==', TENANT))));
  });

  test('staff of another tenant are denied events and tasks', async () => {
    const db = otherStaff().firestore();
    await assertFails(setDoc(doc(db, 'events/night'), newEvent()));
    await assertFails(updateDoc(doc(db, 'events/welcome-week'), { name: 'Hacked' }));
    await assertFails(deleteDoc(doc(db, 'events/welcome-week')));
    await assertFails(getDoc(doc(db, 'tasks/task-1')));
    await assertFails(setDoc(doc(db, 'tasks/new'), newTask()));
    await assertFails(updateDoc(doc(db, 'tasks/task-1'), { points: 999 }));
  });

  test('staff cannot move an event or task into another tenant', async () => {
    const db = otherStaff().firestore();
    await assertFails(setDoc(doc(db, 'tasks/stolen'), newTask(TENANT)));
    await assertFails(updateDoc(doc(owner().firestore(), 'events/welcome-week'), { tenantId: OTHER }));
    await assertFails(updateDoc(doc(owner().firestore(), 'tasks/task-1'), { tenantId: OTHER }));
  });

  test('staff cannot attach a task to another tenant\'s event', async () => {
    const db = owner().firestore();
    await assertFails(setDoc(doc(db, 'tasks/new'), { ...newTask(), eventId: 'other-event' }));
    await assertFails(setDoc(doc(db, 'tasks/new'), { ...newTask(), eventId: 'no-such-event' }));
    await assertFails(updateDoc(doc(db, 'tasks/task-1'), { eventId: 'other-event' }));
  });

  test('players and bad tokens cannot write events or tasks', async () => {
    for (const ctx of [player(), badRole(), playerWithTenant()]) {
      const db = ctx.firestore();
      await assertFails(setDoc(doc(db, 'events/night'), newEvent()));
      await assertFails(updateDoc(doc(db, 'events/welcome-week'), { name: 'Hacked' }));
      await assertFails(setDoc(doc(db, 'tasks/new'), newTask()));
    }
  });
});

describe('quiz answers', () => {
  test('staff read and write the private answer of their tenant\'s task', async () => {
    const db = organiser().firestore();
    await assertSucceeds(getDoc(doc(db, 'tasks/task-1/private/answer')));
    await assertSucceeds(setDoc(doc(db, 'tasks/task-1/private/answer'), { quizCorrectAnswer: 'Havel' }));
  });

  test('staff create a task and its answer in one batch', async () => {
    const db = organiser().firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, 'tasks/quiz-new'), { ...newTask(), type: 'QUIZ' });
    batch.set(doc(db, 'tasks/quiz-new/private/answer'), { quizCorrectAnswer: 42 });
    await assertSucceeds(batch.commit());
  });

  test('staff delete a task together with its answer', async () => {
    const db = organiser().firestore();
    const batch = writeBatch(db);
    batch.delete(doc(db, 'tasks/task-1'));
    batch.delete(doc(db, 'tasks/task-1/private/answer'));
    await assertSucceeds(batch.commit());
  });

  test('staff of another tenant cannot delete an answer', async () => {
    await assertFails(deleteDoc(doc(otherStaff().firestore(), 'tasks/task-1/private/answer')));
  });

  test('staff of another tenant and players never see an answer', async () => {
    await assertFails(getDoc(doc(otherStaff().firestore(), 'tasks/task-1/private/answer')));
    await assertFails(setDoc(doc(otherStaff().firestore(), 'tasks/task-1/private/answer'), { quizCorrectAnswer: 'x' }));
    await assertFails(getDoc(doc(player().firestore(), 'tasks/task-1/private/answer')));
    await assertFails(getDoc(doc(playerWithTenant().firestore(), 'tasks/task-1/private/answer')));
  });
});

describe('tenant settings', () => {
  test('an owner edits the branding of their tenant', async () => {
    await assertSucceeds(updateDoc(doc(owner().firestore(), `tenants/${TENANT}`), { name: 'ESN Berlin e.V.', primaryColor: '#ff00aa' }));
  });

  test('an organiser cannot edit the tenant', async () => {
    await assertFails(updateDoc(doc(organiser().firestore(), `tenants/${TENANT}`), { name: 'Mine now' }));
  });

  test('an owner cannot edit another tenant or the tenant id', async () => {
    await assertFails(updateDoc(doc(otherStaff().firestore(), `tenants/${TENANT}`), { name: 'Hacked' }));
    await assertFails(updateDoc(doc(owner().firestore(), `tenants/${TENANT}`), { tenantId: OTHER }));
  });

  test('tenants are never created or deleted from a client', async () => {
    await assertFails(setDoc(doc(owner().firestore(), 'tenants/new-org'), { tenantId: 'new-org', name: 'New' }));
    await assertFails(deleteDoc(doc(owner().firestore(), `tenants/${TENANT}`)));
  });
});

describe('teams and members', () => {
  test('staff read and list the teams of their tenant', async () => {
    const db = organiser().firestore();
    await assertSucceeds(getDoc(doc(db, 'teams/team-a')));
    await assertSucceeds(getDocs(query(collection(db, 'teams'), where('tenantId', '==', TENANT))));
  });

  test('staff read the members of their tenant\'s teams', async () => {
    const db = organiser().firestore();
    await assertSucceeds(getDoc(doc(db, 'teams/team-a/members/player-uid')));
    await assertSucceeds(getDocs(collection(db, 'teams/team-a/members')));
  });

  test('staff rename a team or switch it off, nothing else', async () => {
    const db = organiser().firestore();
    await assertSucceeds(updateDoc(doc(db, 'teams/team-a'), { teamName: 'Alpha', isActive: false }));
    await assertFails(updateDoc(doc(db, 'teams/team-a'), { score: 9999 }));
    await assertFails(updateDoc(doc(db, 'teams/team-a'), { accessCode: 'EASY2345' }));
    await assertFails(updateDoc(doc(db, 'teams/team-a'), { completedTaskIds: ['task-1'] }));
  });

  test('teams are still created and deleted only by the server', async () => {
    const db = owner().firestore();
    await assertFails(setDoc(doc(db, 'teams/new'), { tenantId: TENANT, eventId: 'welcome-week', accessCode: 'NEWTEAM2' }));
    await assertFails(deleteDoc(doc(db, 'teams/team-a')));
  });

  test('staff of another tenant see no teams or members', async () => {
    const db = otherStaff().firestore();
    await assertFails(getDoc(doc(db, 'teams/team-a')));
    await assertFails(getDocs(query(collection(db, 'teams'), where('tenantId', '==', TENANT))));
    await assertFails(getDoc(doc(db, 'teams/team-a/members/player-uid')));
    await assertFails(updateDoc(doc(db, 'teams/team-a'), { teamName: 'Hacked' }));
  });

  test('a player cannot list teams or read other teams', async () => {
    await assertFails(getDocs(query(collection(player().firestore(), 'teams'), where('tenantId', '==', TENANT))));
    await assertFails(getDoc(doc(playerWithTenant().firestore(), 'teams/team-x')));
  });
});

describe('submissions', () => {
  test('staff read and list the submissions of their tenant', async () => {
    const db = organiser().firestore();
    await assertSucceeds(getDoc(doc(db, 'submissions/team-a_task-1')));
    await assertSucceeds(getDocs(query(collection(db, 'submissions'), where('tenantId', '==', TENANT))));
  });

  test('staff cannot approve, reject or delete from a client (reviewSubmission does)', async () => {
    const db = owner().firestore();
    await assertFails(updateDoc(doc(db, 'submissions/team-a_task-1'), { status: 'rejected' }));
    await assertFails(deleteDoc(doc(db, 'submissions/team-a_task-1')));
  });

  test('staff of another tenant and bad tokens are denied', async () => {
    await assertFails(getDoc(doc(otherStaff().firestore(), 'submissions/team-a_task-1')));
    await assertFails(getDocs(query(collection(badRole().firestore(), 'submissions'), where('tenantId', '==', TENANT))));
  });
});

describe('submission media', () => {
  test('staff view the photos and videos of their tenant', async () => {
    await assertSucceeds(getBytes(ref(organiser().storage(), MEDIA)));
  });

  test('staff of another tenant and players of another team cannot', async () => {
    await assertFails(getBytes(ref(otherStaff().storage(), MEDIA)));
    await assertFails(getBytes(ref(player().storage(), OTHER_MEDIA)));
    await assertFails(getBytes(ref(badRole().storage(), MEDIA)));
  });

  test('staff cannot upload or replace media', async () => {
    const photo = new Uint8Array([0xff, 0xd8, 0xff]);
    await assertFails(uploadBytes(ref(owner().storage(), MEDIA), photo, { contentType: 'image/jpeg' }));
  });
});

describe('event controls (F6)', () => {
  test('staff freeze and unfreeze only through setEventState, so the board can be rebuilt', async () => {
    await assertFails(updateDoc(doc(owner().firestore(), 'events/welcome-week'), { leaderboardFrozen: true }));
    await assertSucceeds(updateDoc(doc(owner().firestore(), 'events/welcome-week'), { isPaused: true }));
  });
});
