import { beforeEach, describe, expect, it, vi } from 'vitest';

// #165: a signed-out player (after logout, or on a new phone) asks for a
// sign-in link on the join screen, and the link brings back their team
const sdk = vi.hoisted(() => ({
  callable: vi.fn(),
  sendSignInLinkToEmail: vi.fn(),
  isSignInWithEmailLink: vi.fn(),
  signInWithEmailLink: vi.fn(),
  linkWithCredential: vi.fn(),
  getIdToken: vi.fn(),
  credentialWithLink: vi.fn((email: string, link: string) => ({ email, link })),
  auth: { currentUser: null as { uid: string; isAnonymous: boolean } | null },
}));

vi.mock('firebase/functions', () => ({ httpsCallable: () => sdk.callable }));
vi.mock('firebase/auth', () => ({
  EmailAuthProvider: { credentialWithLink: sdk.credentialWithLink },
  getIdToken: sdk.getIdToken,
  isSignInWithEmailLink: sdk.isSignInWithEmailLink,
  linkWithCredential: sdk.linkWithCredential,
  sendSignInLinkToEmail: sdk.sendSignInLinkToEmail,
  signInWithEmailLink: sdk.signInWithEmailLink,
}));
vi.mock('./firebase.service', () => ({
  getFirebaseAuth: () => sdk.auth,
  getFirebaseFunctions: () => ({}),
}));

const { EMAIL_FOR_LINK_KEY, completeEmailLink, forgetEmailForLink, sendSignInLink } = await import('./emailLink');

const LINK = 'https://app.example/?mode=signIn&oobCode=abc&apiKey=key';
const askEmail = vi.fn();
const existing = { uid: 'ada', metadata: { creationTime: 'Mon, 14 Dec 2026 10:00:00 GMT', lastSignInTime: 'Fri, 18 Dec 2026 20:00:00 GMT' } };

describe('sendSignInLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sdk.auth.currentUser = null;
    sdk.isSignInWithEmailLink.mockReturnValue(true);
  });

  it('sends a link to the app and remembers the email', async () => {
    await sendSignInLink(' ada@example.com ', 'https://app.example');

    expect(sdk.sendSignInLinkToEmail).toHaveBeenCalledWith(sdk.auth, 'ada@example.com', {
      url: 'https://app.example/',
      handleCodeInApp: true,
    });
    expect(localStorage.getItem(EMAIL_FOR_LINK_KEY)).toBe('ada@example.com');
  });

  it('signs in to the saved account, also when a teamless anonymous player is signed in', async () => {
    sdk.auth.currentUser = { uid: 'anon-1', isAnonymous: true };
    await sendSignInLink('ada@example.com', 'https://app.example');
    sdk.signInWithEmailLink.mockResolvedValue({ user: existing });

    expect(await completeEmailLink(LINK, askEmail)).toBe('signed-in');

    expect(sdk.signInWithEmailLink).toHaveBeenCalledWith(sdk.auth, 'ada@example.com', LINK);
    expect(sdk.linkWithCredential).not.toHaveBeenCalled();
    expect(askEmail).not.toHaveBeenCalled();
  });

  it('says no team saved this email, and removes the empty account Firebase made', async () => {
    await sendSignInLink('new@example.com', 'https://app.example');
    const remove = vi.fn().mockResolvedValue(undefined);
    const at = 'Fri, 18 Dec 2026 20:00:00 GMT';
    sdk.signInWithEmailLink.mockResolvedValue({ user: { uid: 'new', delete: remove, metadata: { creationTime: at, lastSignInTime: at } } });

    expect(await completeEmailLink(LINK, askEmail)).toBe('no-account');
    expect(remove).toHaveBeenCalledOnce();
  });

  it('is forgotten on logout, so a later save-progress link links again', async () => {
    await sendSignInLink('ada@example.com', 'https://app.example');
    forgetEmailForLink();

    expect(localStorage.length).toBe(0);
  });
});
