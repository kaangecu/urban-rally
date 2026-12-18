import { beforeEach, describe, expect, it, vi } from 'vitest';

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

const { EMAIL_FOR_LINK_KEY, completeEmailLink, sendEmailLink } = await import('./emailLink');

const LINK = 'https://app.example/?mode=signIn&oobCode=abc&apiKey=key';
const authError = (code: string) => Object.assign(new Error('x'), { code });

describe('sendEmailLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('sends the link and remembers the email, without touching the account', async () => {
    await sendEmailLink(' ada@example.com ', 'https://app.example');

    expect(sdk.sendSignInLinkToEmail).toHaveBeenCalledWith(sdk.auth, 'ada@example.com', {
      url: 'https://app.example/',
      handleCodeInApp: true,
    });
    expect(sdk.callable).not.toHaveBeenCalled();
    expect(localStorage.getItem(EMAIL_FOR_LINK_KEY)).toBe('ada@example.com');
  });
});

describe('completeEmailLink', () => {
  const askEmail = vi.fn();
  const anonymous = { uid: 'anon-1', isAnonymous: true };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sdk.auth.currentUser = null;
    sdk.isSignInWithEmailLink.mockReturnValue(true);
    sdk.signInWithEmailLink.mockResolvedValue({ user: { uid: 'uid-1' } });
    sdk.linkWithCredential.mockResolvedValue({ user: anonymous });
  });

  it('ignores a page that is not a sign-in link', async () => {
    sdk.isSignInWithEmailLink.mockReturnValue(false);
    expect(await completeEmailLink('https://app.example/tasks', askEmail)).toBe('none');
    expect(sdk.signInWithEmailLink).not.toHaveBeenCalled();
  });

  it('links the email to the anonymous player on the phone that asked for it', async () => {
    sdk.auth.currentUser = anonymous;
    localStorage.setItem(EMAIL_FOR_LINK_KEY, 'ada@example.com');

    expect(await completeEmailLink(LINK, askEmail)).toBe('saved');

    expect(sdk.credentialWithLink).toHaveBeenCalledWith('ada@example.com', LINK);
    expect(sdk.linkWithCredential).toHaveBeenCalledWith(anonymous, { email: 'ada@example.com', link: LINK });
    expect(sdk.getIdToken).toHaveBeenCalledWith(anonymous, true);
    expect(sdk.callable).toHaveBeenCalledWith({});
    expect(sdk.signInWithEmailLink).not.toHaveBeenCalled();
    expect(localStorage.getItem(EMAIL_FOR_LINK_KEY)).toBeNull();
  });

  it('keeps the anonymous player when the email belongs to another account', async () => {
    sdk.auth.currentUser = anonymous;
    localStorage.setItem(EMAIL_FOR_LINK_KEY, 'ada@example.com');
    sdk.linkWithCredential.mockRejectedValue(authError('auth/credential-already-in-use'));

    expect(await completeEmailLink(LINK, askEmail)).toBe('email-in-use');

    expect(sdk.signInWithEmailLink).not.toHaveBeenCalled();
  });

  it('signs in to the saved account in the same browser after a logout', async () => {
    localStorage.setItem(EMAIL_FOR_LINK_KEY, 'ada@example.com');

    expect(await completeEmailLink(LINK, askEmail)).toBe('signed-in');

    expect(askEmail).not.toHaveBeenCalled();
    expect(sdk.signInWithEmailLink).toHaveBeenCalledWith(sdk.auth, 'ada@example.com', LINK);
    expect(localStorage.getItem(EMAIL_FOR_LINK_KEY)).toBeNull();
  });

  it('asks for the email again when the link opens in another browser', async () => {
    sdk.auth.currentUser = anonymous;
    askEmail.mockResolvedValue('ada@example.com');

    expect(await completeEmailLink(LINK, askEmail)).toBe('signed-in');

    expect(askEmail).toHaveBeenCalledOnce();
    expect(sdk.linkWithCredential).not.toHaveBeenCalled();
    expect(sdk.signInWithEmailLink).toHaveBeenCalledWith(sdk.auth, 'ada@example.com', LINK);
  });

  it('stops when the player gives no email', async () => {
    askEmail.mockResolvedValue(null);
    expect(await completeEmailLink(LINK, askEmail)).toBe('cancelled');
    expect(sdk.signInWithEmailLink).not.toHaveBeenCalled();
  });

  it('reports an expired or used link', async () => {
    localStorage.setItem(EMAIL_FOR_LINK_KEY, 'ada@example.com');
    sdk.signInWithEmailLink.mockRejectedValue(authError('auth/invalid-action-code'));

    expect(await completeEmailLink(LINK, askEmail)).toBe('expired');
  });

  it('reports an email that does not match the link', async () => {
    askEmail.mockResolvedValue('someone@example.com');
    sdk.signInWithEmailLink.mockRejectedValue(authError('auth/invalid-email'));

    expect(await completeEmailLink(LINK, askEmail)).toBe('wrong-email');
  });
});
