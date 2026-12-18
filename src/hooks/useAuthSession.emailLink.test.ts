import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// Review of #111: logout forgets the email that waits for a sign-in link
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: () => () => {},
  signOut: vi.fn().mockResolvedValue(undefined),
  getIdTokenResult: vi.fn(),
}));
vi.mock('../services/team.service', () => ({ loadTeam: vi.fn(), leaveTeam: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../services/firebase.service', () => ({ getFirebaseAuth: () => ({ currentUser: { isAnonymous: false } }) }));

const { useAuthSession } = await import('./useAuthSession');
const { EMAIL_FOR_LINK_KEY } = await import('../services/emailLink');

describe('useAuthSession logout', () => {
  it('forgets the email waiting for a sign-in link', async () => {
    localStorage.setItem(EMAIL_FOR_LINK_KEY, 'ada@example.com');
    const { result } = renderHook(() => useAuthSession());

    await act(() => result.current.logout());

    expect(localStorage.getItem(EMAIL_FOR_LINK_KEY)).toBeNull();
  });
});
