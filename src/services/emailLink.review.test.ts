import { beforeEach, describe, expect, it, vi } from 'vitest';

// Review of #111: a shared phone and a link opened outside the game's browser
const sdk = vi.hoisted(() => ({
  callable: vi.fn(),
  sendSignInLinkToEmail: vi.fn(),
  signInWithEmailLink: vi.fn(),
  linkWithCredential: vi.fn(),
  auth: { currentUser: null as { uid: string; isAnonymous: boolean } | null },
}));

vi.mock('firebase/functions', () => ({ httpsCallable: () => sdk.callable }));
vi.mock('firebase/auth', () => ({
  EmailAuthProvider: { credentialWithLink: (email: string, link: string) => ({ email, link }) },
  getIdToken: vi.fn(),
  isSignInWithEmailLink: () => true,
  linkWithCredential: sdk.linkWithCredential,
  sendSignInLinkToEmail: sdk.sendSignInLinkToEmail,
  signInWithEmailLink: sdk.signInWithEmailLink,
}));
vi.mock('./firebase.service', () => ({ getFirebaseAuth: () => sdk.auth, getFirebaseFunctions: () => ({}) }));

const { EMAIL_FOR_LINK_KEY, completeEmailLink, forgetEmailForLink, sendEmailLink } = await import('./emailLink');

const LINK = 'https://app.example/?mode=signIn&oobCode=abc&apiKey=key';
const askEmail = vi.fn();

describe('email link on a shared phone', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sdk.auth.currentUser = null;
  });

  it('does not link the first player\'s email to the next player\'s account', async () => {
    sdk.auth.currentUser = { uid: 'player-a', isAnonymous: true };
    await sendEmailLink('ada@example.com', 'https://app.example');
    // A logs out without clearing anything; B joins on the same phone
    sdk.auth.currentUser = { uid: 'player-b', isAnonymous: true };
    askEmail.mockResolvedValue(null);

    await completeEmailLink(LINK, askEmail);

    expect(sdk.linkWithCredential).not.toHaveBeenCalled();
  });

  it('forgets the remembered email', async () => {
    sdk.auth.currentUser = { uid: 'player-a', isAnonymous: true };
    await sendEmailLink('ada@example.com', 'https://app.example');

    forgetEmailForLink();

    expect(localStorage.getItem(EMAIL_FOR_LINK_KEY)).toBeNull();
    expect(localStorage.length).toBe(0);
  });
});

describe('email link opened outside the game\'s browser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sdk.auth.currentUser = null;
  });

  it('removes the new empty account and asks to open the link on the phone that plays', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const at = 'Fri, 18 Dec 2026 20:00:00 GMT';
    sdk.signInWithEmailLink.mockResolvedValue({
      user: { uid: 'new', delete: remove, metadata: { creationTime: at, lastSignInTime: at } },
    });
    askEmail.mockResolvedValue('ada@example.com');

    expect(await completeEmailLink(LINK, askEmail)).toBe('other-device');
    expect(remove).toHaveBeenCalledOnce();
  });

  it('signs in to an account that already existed', async () => {
    const remove = vi.fn();
    sdk.signInWithEmailLink.mockResolvedValue({
      user: { uid: 'a', delete: remove, metadata: { creationTime: 'Mon, 14 Dec 2026 10:00:00 GMT', lastSignInTime: 'Fri, 18 Dec 2026 20:00:00 GMT' } },
    });
    askEmail.mockResolvedValue('ada@example.com');

    expect(await completeEmailLink(LINK, askEmail)).toBe('signed-in');
    expect(remove).not.toHaveBeenCalled();
  });
});
