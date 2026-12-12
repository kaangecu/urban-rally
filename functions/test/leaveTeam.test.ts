import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT_ID, callFunction, signInAnonymously } from './emulator';

let app: App;
let db: Firestore;

const now = new Date();
const later = new Date(now.getTime() + 24 * 60 * 60 * 1000);
const join = (code: string, idToken: string) =>
  callFunction('joinTeam', { code, displayName: 'Ada', consentVersion: '2026-10' }, idToken);
const leave = (idToken?: string) => callFunction<{ left: boolean }>('leaveTeam', {}, idToken);

beforeAll(async () => {
  app = initializeApp({ projectId: PROJECT_ID }, 'leaveTeam-test');
  db = getFirestore(app);
  const stamps = { tenantId: 'leave-org', createdAt: now, updatedAt: now };
  await db.doc('tenants/leave-org').set({ ...stamps, name: 'Leave Org', slug: 'leave-org', primaryColor: '#000000', isActive: true });
  await db.doc('events/leave-event').set({
    ...stamps, name: 'Leave Event', startDate: now, endDate: later, isActive: true, maxTeamSize: 1,
    mapCenter: { lat: 52.52, lng: 13.405 }, mapZoom: 13,
  });
  await db.doc('teams/team-leave').set({
    ...stamps, eventId: 'leave-event', accessCode: 'LEAVEAAA', teamName: 'Leavers', memberCount: 0, score: 0,
    completedTaskIds: [], isActive: true,
  });
});

afterAll(async () => {
  await deleteApp(app);
});

describe('leaveTeam', () => {
  it('rejects a signed-out caller', async () => {
    const response = await leave();
    expect(response.body.error?.status).toBe('UNAUTHENTICATED');
  });

  it('frees the slot so someone else can join the full team', async () => {
    const first = await signInAnonymously();
    await join('LEAVEAAA', first.idToken);

    const response = await leave(first.idToken);
    const second = await signInAnonymously();
    const rejoin = await join('LEAVEAAA', second.idToken);

    expect(response.body.result).toEqual({ left: true });
    expect((await db.doc(`teams/team-leave/members/${first.uid}`).get()).exists).toBe(false);
    expect(rejoin.body.result).toMatchObject({ teamId: 'team-leave' });
    expect((await db.doc('teams/team-leave').get()).get('memberCount')).toBe(1);
  });

  it('clears the team claims and keeps staff claims', async () => {
    await db.doc('teams/team-leave-2').set({
      tenantId: 'leave-org', eventId: 'leave-event', accessCode: 'LEAVEBBB', teamName: 'Leavers 2', memberCount: 0,
      score: 0, completedTaskIds: [], isActive: true, createdAt: now, updatedAt: now,
    });
    const { idToken, uid } = await signInAnonymously();
    await getAuth(app).setCustomUserClaims(uid, { staffTenantId: 'leave-org', staffRole: 'viewer' });
    await join('LEAVEBBB', idToken);

    await leave(idToken);

    expect((await getAuth(app).getUser(uid)).customClaims).toEqual({ staffTenantId: 'leave-org', staffRole: 'viewer' });
    expect((await db.doc(`joinAttempts/${uid}`).get()).get('teamId')).toBeUndefined();
  });

  it('is a no-op for a player without a team', async () => {
    const { idToken } = await signInAnonymously();
    const response = await leave(idToken);
    expect(response.body.result).toEqual({ left: false });
  });
});
