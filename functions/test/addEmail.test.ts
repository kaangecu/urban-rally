import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROJECT_ID, callFunction, signInAnonymously } from './emulator';

let app: App;
let db: Firestore;

/**
 * A user who joined team-mail, with a fresh token carrying the claims. With
 * an email, the account has it verified, as after opening the sign-in link.
 */
async function member(email?: string) {
  const { uid } = await signInAnonymously();
  if (email) await getAuth(app).updateUser(uid, { email, emailVerified: true });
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

  it('refuses an account without a verified email', async () => {
    const { uid, idToken } = await member();

    const response = await addEmail('victim@example.com', idToken);

    expect(response.body.error?.status).toBe('FAILED_PRECONDITION');
    expect((await getAuth(app).getUser(uid)).email).toBeUndefined();
    expect((await db.doc(`teams/team-mail/members/${uid}`).get()).get('email')).toBeUndefined();
  });

  it('copies the verified email to the member doc and ignores the email sent', async () => {
    const { uid, idToken } = await member('Ada.Lovelace@Example.com');

    const response = await addEmail('someone-else@example.com', idToken);

    expect(response.status).toBe(200);
    expect((await db.doc(`teams/team-mail/members/${uid}`).get()).get('email')).toBe('ada.lovelace@example.com');
    const user = await getAuth(app).getUser(uid);
    expect(user.email).toBe('ada.lovelace@example.com');
    expect(user.customClaims).toEqual({ teamId: 'team-mail', tenantId: 'mail-org' });
  });
});
