// I4 (#101): joinTeam and acceptConsent record only the current version.
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONSENT_VERSION } from '../../shared/legal';
import { PROJECT_ID, callFunction, signInAnonymously, signInWithClaims } from './emulator';

const TENANT = 'consent-org';
const now = new Date();
const stamps = { tenantId: TENANT, createdAt: now, updatedAt: now };

let app: App;
let db: Firestore;

beforeAll(async () => {
  app = initializeApp({ projectId: PROJECT_ID }, 'consent-test');
  db = getFirestore(app);
  await db.doc(`tenants/${TENANT}`).set({ ...stamps, name: 'Consent Org', slug: TENANT, primaryColor: '#000000', isActive: true });
  await db.doc('events/consent-event').set({ ...stamps, name: 'Event', isActive: true, mapCenter: { lat: 52.5, lng: 13.4 }, mapZoom: 13, startDate: now, endDate: new Date(now.getTime() + 86_400_000) });
  await db.doc('teams/consent-team').set({ ...stamps, eventId: 'consent-event', accessCode: 'CNSNT234', teamName: 'C', memberCount: 0, score: 0, completedTaskIds: [], isActive: true });
});

afterAll(async () => {
  await deleteApp(app);
});

describe('consent version', () => {
  it('joinTeam refuses an outdated version, so a stale page re-asks', async () => {
    const { idToken } = await signInAnonymously();
    const { body } = await callFunction('joinTeam', { code: 'CNSNT234', displayName: 'Ada', consentVersion: '2020-01' }, idToken);
    expect(body.error?.status).toBe('INVALID_ARGUMENT');
    expect((body.error as { details?: { reason?: string } } | undefined)?.details?.reason).toBe('consent-outdated');
  });

  it('acceptConsent records the current version on the member', async () => {
    const { uid, idToken } = await signInWithClaims(getAuth(app), { teamId: 'consent-team', tenantId: TENANT });
    await db.doc(`teams/consent-team/members/${uid}`).set({ ...stamps, id: uid, teamId: 'consent-team', displayName: 'Ada', consentVersion: '2020-01', consentAt: now, joinedAt: now });
    const { body } = await callFunction('acceptConsent', { consentVersion: CONSENT_VERSION }, idToken);
    expect(body.error).toBeUndefined();
    const member = (await db.doc(`teams/consent-team/members/${uid}`).get()).data()!;
    expect(member.consentVersion).toBe(CONSENT_VERSION);
    expect(member.consentAt.toDate().getTime()).toBeGreaterThan(now.getTime() - 1);
  });

  it('acceptConsent refuses another version and callers without a team', async () => {
    const { idToken } = await signInWithClaims(getAuth(app), { teamId: 'consent-team', tenantId: TENANT });
    expect((await callFunction('acceptConsent', { consentVersion: '2020-01' }, idToken)).body.error?.status).toBe('FAILED_PRECONDITION');
    const { idToken: noTeam } = await signInAnonymously();
    expect((await callFunction('acceptConsent', { consentVersion: CONSENT_VERSION }, noTeam)).body.error?.status).toBe('PERMISSION_DENIED');
  });
});
