import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '../store/authStore';
import { useTaskStore } from '../store/taskStore';
import { completeEmailLink } from '../services/emailLink';
import { useEmailLinkSignIn } from './useEmailLinkSignIn';

vi.mock('../services/emailLink', () => ({ completeEmailLink: vi.fn() }));
vi.mock('../services/event.service', () => ({ getEventById: vi.fn() }));

describe('useEmailLinkSignIn without a team on this phone', () => {
  // #164: the join screen keeps showing the result (it reads authStore.error)
  it('puts the result on the join screen, not in a game notice', async () => {
    useAuthStore.setState({ team: null, error: null });
    useTaskStore.setState({ notice: null });
    window.history.pushState(null, '', '/?mode=signIn&oobCode=join-screen');
    vi.mocked(completeEmailLink).mockResolvedValue('expired');

    renderHook(() => useEmailLinkSignIn());

    await vi.waitFor(() => expect(useAuthStore.getState().error).toMatch(/expired/i));
    expect(useTaskStore.getState().notice).toBeNull();
  });
});

describe('useEmailLinkSignIn for a link asked for on the join screen', () => {
  // #165
  it('says when no team has saved the email', async () => {
    useAuthStore.setState({ team: null, error: null });
    window.history.pushState(null, '', '/?mode=signIn&oobCode=no-account');
    vi.mocked(completeEmailLink).mockResolvedValue('no-account' as never);

    renderHook(() => useEmailLinkSignIn());

    await vi.waitFor(() => expect(useAuthStore.getState().error).toMatch(/no team has saved this email/i));
  });
});
