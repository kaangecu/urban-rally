import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  callable: vi.fn(),
  sendSignInLinkToEmail: vi.fn(),
  isSignInWithEmailLink: vi.fn(),
  signInWithEmailLink: vi.fn(),
}));

vi.mock('firebase/functions', () => ({ httpsCallable: () => sdk.callable }));
vi.mock('firebase/auth', () => ({
  sendSignInLinkToEmail: sdk.sendSignInLinkToEmail,
  isSignInWithEmailLink: sdk.isSignInWithEmailLink,
  signInWithEmailLink: sdk.signInWithEmailLink,
}));
vi.mock('./firebase.service', () => ({
  getFirebaseAuth: () => ({}),
  getFirebaseFunctions: () => ({}),
}));

const { EMAIL_FOR_LINK_KEY, completeEmailLink, sendEmailLink } = await import('./emailLink');

const LINK = 'https://app.example/?mode=signIn&oobCode=abc&apiKey=key';

describe('sendEmailLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('adds the email on the server, then sends the link and remembers the email', async () => {
    await sendEmailLink('ada@example.com', 'https://app.example');

    expect(sdk.callable).toHaveBeenCalledWith({ email: 'ada@example.com' });
    expect(sdk.sendSignInLinkToEmail).toHaveBeenCalledWith({}, 'ada@example.com', {
      url: 'https://app.example/',
      handleCodeInApp: true,
    });
    expect(sdk.callable.mock.invocationCallOrder[0]).toBeLessThan(sdk.sendSignInLinkToEmail.mock.invocationCallOrder[0]);
    expect(localStorage.getItem(EMAIL_FOR_LINK_KEY)).toBe('ada@example.com');
  });
});

describe('completeEmailLink', () => {
  const askEmail = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sdk.isSignInWithEmailLink.mockReturnValue(true);
    sdk.signInWithEmailLink.mockResolvedValue({ user: { uid: 'uid-1' } });
  });

  it('ignores a page that is not a sign-in link', async () => {
    sdk.isSignInWithEmailLink.mockReturnValue(false);
    expect(await completeEmailLink('https://app.example/tasks', askEmail)).toBe('none');
    expect(sdk.signInWithEmailLink).not.toHaveBeenCalled();
  });

  it('signs in with a valid link in the same browser, without asking', async () => {
    localStorage.setItem(EMAIL_FOR_LINK_KEY, 'ada@example.com');

    expect(await completeEmailLink(LINK, askEmail)).toBe('signed-in');

    expect(askEmail).not.toHaveBeenCalled();
    expect(sdk.signInWithEmailLink).toHaveBeenCalledWith({}, 'ada@example.com', LINK);
    expect(localStorage.getItem(EMAIL_FOR_LINK_KEY)).toBeNull();
  });

  it('asks for the email again when the link opens in another browser', async () => {
    askEmail.mockResolvedValue('ada@example.com');

    expect(await completeEmailLink(LINK, askEmail)).toBe('signed-in');

    expect(askEmail).toHaveBeenCalledOnce();
    expect(sdk.signInWithEmailLink).toHaveBeenCalledWith({}, 'ada@example.com', LINK);
  });

  it('stops when the player gives no email', async () => {
    askEmail.mockResolvedValue(null);
    expect(await completeEmailLink(LINK, askEmail)).toBe('cancelled');
    expect(sdk.signInWithEmailLink).not.toHaveBeenCalled();
  });

  it('reports an expired or used link', async () => {
    localStorage.setItem(EMAIL_FOR_LINK_KEY, 'ada@example.com');
    sdk.signInWithEmailLink.mockRejectedValue(Object.assign(new Error('x'), { code: 'auth/invalid-action-code' }));

    expect(await completeEmailLink(LINK, askEmail)).toBe('expired');
  });

  it('reports an email that does not match the link', async () => {
    askEmail.mockResolvedValue('someone@example.com');
    sdk.signInWithEmailLink.mockRejectedValue(Object.assign(new Error('x'), { code: 'auth/invalid-email' }));

    expect(await completeEmailLink(LINK, askEmail)).toBe('wrong-email');
  });
});
