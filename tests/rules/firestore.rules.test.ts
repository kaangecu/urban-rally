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
  increment,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';

const PLAYER = 'player-uid';
const HOUR = 60 * 60 * 1000;
const unlocked = () => Timestamp.fromMillis(Date.now() - HOUR);
const STRANGER = 'stranger-uid';
// The claims joinTeam (B1) sets on a member's token
const TEAM_A = { teamId: 'team-a', tenantId: 'esn-berlin', eventId: 'welcome-week' };

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-urban-rally',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'tenants/esn-berlin'), { name: 'ESN Berlin' });
    await setDoc(doc(db, 'events/welcome-week'), { tenantId: 'esn-berlin' });
    await setDoc(doc(db, 'tasks/task-1'), {
      tenantId: 'esn-berlin',
      eventId: 'welcome-week',
      unlockAt: unlocked(),
      quizCorrectAnswer: 'Berlin',
    });
    await setDoc(doc(db, 'tasks/locked-task'), {
      tenantId: 'esn-berlin', eventId: 'welcome-week', unlockAt: Timestamp.fromMillis(Date.now() + HOUR),
    });
    await setDoc(doc(db, 'tasks/next-event-task'), { tenantId: 'esn-berlin', eventId: 'next-month', unlockAt: unlocked() });
    await setDoc(doc(db, 'tenants/other-org'), { name: 'Other Org' });
    await setDoc(doc(db, 'tasks/other-task'), { tenantId: 'other-org', eventId: 'other-event', unlockAt: unlocked() });
    await setDoc(doc(db, 'teams/team-a'), {
      tenantId: 'esn-berlin',
      eventId: 'welcome-week',
      accessCode: 'TEAMA2025',
      score: 0,
      completedTaskIds: [],
    });
    await setDoc(doc(db, 'teams/team-a/members/player-uid'), {
      teamId: 'team-a', tenantId: 'esn-berlin', displayName: 'Ada', consentVersion: '2026-10',
    });
    await setDoc(doc(db, 'teams/team-a/members/teammate-uid'), {
      teamId: 'team-a', tenantId: 'esn-berlin', displayName: 'Grace', consentVersion: '2026-10',
    });
    await setDoc(doc(db, 'teams/team-b'), {
      tenantId: 'esn-berlin',
      eventId: 'welcome-week',
      accessCode: 'TEAMB2025',
      score: 0,
      completedTaskIds: [],
    });
    await setDoc(doc(db, 'submissions/sub-b'), {
      teamId: 'team-b',
      tenantId: 'esn-berlin',
      status: 'pending',
    });
  });
});

const asPlayer = () => env.authenticatedContext(PLAYER, TEAM_A).firestore();
const asStranger = () => env.authenticatedContext(STRANGER).firestore();
// A signed-in user who wrote claims into their own profile can't fake a token,
// but a member of team B is a real token with another team in it
const asTeamB = () => env.authenticatedContext('team-b-uid', { teamId: 'team-b', tenantId: 'esn-berlin', eventId: 'welcome-week' }).firestore();
const asGuest = () => env.unauthenticatedContext().firestore();

describe('content collections', () => {
  test('tenants and events are publicly readable', async () => {
    await assertSucceeds(getDoc(doc(asGuest(), 'tenants/esn-berlin')));
    await assertSucceeds(getDoc(doc(asGuest(), 'events/welcome-week')));
  });

  test('tasks need a signed-in member of the same tenant', async () => {
    await assertFails(getDoc(doc(asGuest(), 'tasks/task-1')));
    await assertFails(getDoc(doc(asStranger(), 'tasks/task-1')));
    await assertSucceeds(getDoc(doc(asPlayer(), 'tasks/task-1')));
    await assertFails(getDoc(doc(asPlayer(), 'tasks/other-task')));
  });

  test('a member cannot read a task before it unlocks', async () => {
    await assertFails(getDoc(doc(asPlayer(), 'tasks/locked-task')));
    await assertFails(
      getDocs(query(
        collection(asPlayer(), 'tasks'),
        where('tenantId', '==', 'esn-berlin'),
        where('eventId', '==', 'welcome-week'),
        where('unlockAt', '<=', Timestamp.fromMillis(Date.now() + 2 * HOUR)),
      ))
    );
  });

  test('a member cannot read tasks of another event in the same tenant', async () => {
    await assertFails(getDoc(doc(asPlayer(), 'tasks/next-event-task')));
    await assertFails(
      getDocs(query(collection(asPlayer(), 'tasks'), where('tenantId', '==', 'esn-berlin'), where('eventId', '==', 'next-month')))
    );
  });

  test('a member can list the tasks of their event', async () => {
    await assertSucceeds(
      getDocs(query(
        collection(asPlayer(), 'tasks'),
        where('tenantId', '==', 'esn-berlin'),
        where('eventId', '==', 'welcome-week'),
        where('unlockAt', '<=', Timestamp.fromMillis(Date.now() - 60_000)),
      ))
    );
    await assertFails(getDocs(collection(asPlayer(), 'tasks')));
    await assertFails(getDocs(query(collection(asPlayer(), 'tasks'), where('tenantId', '==', 'esn-berlin'))));
    await assertFails(
      getDocs(query(collection(asPlayer(), 'tasks'), where('tenantId', '==', 'esn-berlin'), where('eventId', '==', 'welcome-week')))
    );
  });

  test('quiz answers are private to the server', async () => {
    await assertFails(getDoc(doc(asPlayer(), 'tasks/task-1/private/answer')));
    await assertFails(getDoc(doc(asStranger(), 'tasks/task-1/private/answer')));
    await assertFails(setDoc(doc(asPlayer(), 'tasks/task-1/private/answer'), { quizCorrectAnswer: 'x' }));
  });

  test('nobody can write tenants, events or tasks from a client', async () => {
    const db = asStranger();
    await assertFails(setDoc(doc(db, 'tenants/esn-berlin'), { name: 'Hacked' }));
    await assertFails(deleteDoc(doc(db, 'events/welcome-week')));
    await assertFails(setDoc(doc(db, 'tasks/evil'), { title: 'Spam' }));
  });
});

describe('teams', () => {
  test('a member reads their own team', async () => {
    await assertSucceeds(getDoc(doc(asPlayer(), 'teams/team-a')));
  });

  test('a non-member is denied', async () => {
    await assertFails(getDoc(doc(asPlayer(), 'teams/team-b')));
    await assertFails(getDoc(doc(asStranger(), 'teams/team-a')));
    await assertFails(getDoc(doc(asGuest(), 'teams/team-a')));
  });

  test('teams cannot be listed or looked up by access code', async () => {
    await assertFails(getDocs(collection(asPlayer(), 'teams')));
    await assertFails(
      getDocs(query(collection(asStranger(), 'teams'), where('accessCode', '==', 'TEAMA2025')))
    );
  });

  test('a member cannot change score, completed tasks or identity fields', async () => {
    const db = asPlayer();
    await assertFails(updateDoc(doc(db, 'teams/team-a'), { score: increment(1000) }));
    await assertFails(updateDoc(doc(db, 'teams/team-a'), { completedTaskIds: ['task-1'] }));
    await assertFails(updateDoc(doc(db, 'teams/team-a'), { accessCode: 'NEW' }));
    await assertFails(updateDoc(doc(db, 'teams/team-a'), { memberCount: 1 }));
  });

  test('teams cannot be created or deleted from a client', async () => {
    await assertFails(setDoc(doc(asStranger(), 'teams/new-team'), { accessCode: 'X' }));
    await assertFails(deleteDoc(doc(asPlayer(), 'teams/team-a')));
  });
});

describe('team members', () => {
  test('a member reads their team and its members', async () => {
    const db = asPlayer();
    await assertSucceeds(getDoc(doc(db, 'teams/team-a/members/teammate-uid')));
    await assertSucceeds(getDocs(collection(db, 'teams/team-a/members')));
  });

  test("a non-member cannot read a team's members", async () => {
    await assertFails(getDocs(collection(asTeamB(), 'teams/team-a/members')));
    await assertFails(getDoc(doc(asStranger(), 'teams/team-a/members/player-uid')));
  });

  test('a member cannot store an email that is not a short string', async () => {
    const own = doc(asPlayer(), 'teams/team-a/members/player-uid');
    await assertFails(updateDoc(own, { email: { nested: true } }));
    await assertFails(updateDoc(own, { email: 'a'.repeat(255) }));
  });

  test('a member updates only their own name and email', async () => {
    await assertSucceeds(
      updateDoc(doc(asPlayer(), 'teams/team-a/members/player-uid'), { displayName: 'Ada L', email: 'ada@example.com' })
    );
  });

  test("a member can't edit another member", async () => {
    await assertFails(updateDoc(doc(asPlayer(), 'teams/team-a/members/teammate-uid'), { displayName: 'Hacked' }));
  });

  test("a member can't change their team, consent or join time", async () => {
    const own = doc(asPlayer(), 'teams/team-a/members/player-uid');
    await assertFails(updateDoc(own, { teamId: 'team-b' }));
    await assertFails(updateDoc(own, { consentVersion: 'none' }));
    await assertFails(updateDoc(own, { displayName: '' }));
  });

  test('members are only created and deleted by the server', async () => {
    await assertFails(
      setDoc(doc(asTeamB(), 'teams/team-a/members/team-b-uid'), { teamId: 'team-a', displayName: 'Spy' })
    );
    await assertFails(deleteDoc(doc(asPlayer(), 'teams/team-a/members/teammate-uid')));
  });
});

describe('submissions', () => {
  const pending = {
    teamId: 'team-a',
    tenantId: 'esn-berlin',
    taskId: 'task-1',
    status: 'pending',
  };

  test('a player cannot create a submission from the client, even as pending', async () => {
    await assertFails(setDoc(doc(asPlayer(), 'submissions/sub-a'), pending));
  });

  test('a player cannot approve their own submission or award points', async () => {
    const db = asPlayer();
    await assertFails(setDoc(doc(db, 'submissions/sub-a'), { ...pending, status: 'approved' }));
    await assertFails(setDoc(doc(db, 'submissions/sub-a'), { ...pending, pointsAwarded: 50 }));
  });

  test('a signed-in user without team claims cannot submit', async () => {
    await assertFails(setDoc(doc(asStranger(), 'submissions/sub-s'), pending));
  });

  test('a player cannot submit for another team or tenant', async () => {
    const db = asPlayer();
    await assertFails(setDoc(doc(db, 'submissions/sub-x'), { ...pending, teamId: 'team-b' }));
    await assertFails(setDoc(doc(db, 'submissions/sub-y'), { ...pending, tenantId: 'other' }));
  });

  test("another team's submissions are private", async () => {
    await assertFails(getDoc(doc(asPlayer(), 'submissions/sub-b')));
    await assertSucceeds(getDoc(doc(asTeamB(), 'submissions/sub-b')));
  });

  test('submissions cannot be edited after creation', async () => {
    await assertFails(
      updateDoc(doc(asStranger(), 'submissions/sub-b'), { status: 'approved' })
    );
  });
});

describe('everything else', () => {
  test('leaderboard is public read, no client writes', async () => {
    await assertSucceeds(getDoc(doc(asGuest(), 'leaderboard/welcome-week/entries/team-a')));
    await assertFails(
      setDoc(doc(asPlayer(), 'leaderboard/welcome-week/entries/team-a'), { score: 9999 })
    );
  });

  test('join attempts are server-only', async () => {
    await assertFails(getDoc(doc(asPlayer(), 'joinAttempts/player-uid')));
    await assertFails(setDoc(doc(asPlayer(), 'joinAttempts/player-uid'), { failures: 0 }));
  });

  test('unknown collections are denied', async () => {
    await assertFails(setDoc(doc(asPlayer(), 'anything/else'), { a: 1 }));
    await assertFails(getDoc(doc(asPlayer(), 'anything/else')));
  });
});
