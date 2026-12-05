import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT_ID, callFunction, signInAnonymously } from './emulator';

let app: App;
let db: Firestore;

/** An anonymous user who joined team-mail, with a fresh token carrying the claims. */
async function member() {
  const { uid } = await signInAnonymously();
  await getAuth(app).setCustomUserClaims(uid, { teamId: 'team-mail', tenantId: 'mail-org' });
  await db.doc(`teams/team-mail/members/${uid}`).set({ teamId: 'team-mail', tenantId: 'mail-org', displayName: 'Ada' });
  const token = await getAuth(app).createCustomToken(uid);
  const response = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, returnSecureToken: true }) },
  );
  const { idToken } = (await response.json()) as { idToken: string };
  return { uid, idToken };
}

const addEmail = (email: unknown, idToken?: string) => callFunction('addEmail', { email }, idToken);

beforeAll(() => {
  app = initializeApp({ projectId: PROJECT_ID }, 'addEmail-test');
  db = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

describe('addEmail', () => {
  it('rejects a signed-out caller', async () => {
    expect((await addEmail('ada@example.com')).body.error?.status).toBe('UNAUTHENTICATED');
  });

  it('rejects a player who has not joined a team', async () => {
    const { idToken } = await signInAnonymously();
    expect((await addEmail('ada@example.com', idToken)).body.error?.status).toBe('PERMISSION_DENIED');
  });

  it('rejects an invalid email', async () => {
    const { idToken } = await member();
    expect((await addEmail('not-an-email', idToken)).body.error?.status).toBe('INVALID_ARGUMENT');
  });

  it('puts the email on the same uid, unverified, and on the member doc', async () => {
    const { uid, idToken } = await member();

    const response = await addEmail(' Ada.Lovelace@Example.com ', idToken);

    expect(response.status).toBe(200);
    const user = await getAuth(app).getUser(uid);
    expect(user.email).toBe('ada.lovelace@example.com');
    expect(user.emailVerified).toBe(false);
    expect(user.customClaims).toEqual({ teamId: 'team-mail', tenantId: 'mail-org' });
    expect((await db.doc(`teams/team-mail/members/${uid}`).get()).get('email')).toBe('ada.lovelace@example.com');
  });

  it('refuses an email another player already uses', async () => {
    const first = await member();
    const second = await member();
    await addEmail('taken@example.com', first.idToken);

    const response = await addEmail('taken@example.com', second.idToken);

    expect(response.body.error?.status).toBe('ALREADY_EXISTS');
    expect((await getAuth(app).getUser(second.uid)).email).toBeUndefined();
  });

  it('refuses to replace an email that is already verified', async () => {
    const { uid, idToken } = await member();
    await getAuth(app).updateUser(uid, { email: 'verified@example.com', emailVerified: true });

    const response = await addEmail('new@example.com', idToken);

    expect(response.body.error?.status).toBe('FAILED_PRECONDITION');
    expect((await getAuth(app).getUser(uid)).email).toBe('verified@example.com');
  });
});
