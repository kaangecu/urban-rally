import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from './store/authStore';
import { useTaskStore } from './store/taskStore';
import { completeEmailLink } from './services/emailLink';
import App from './App';

// App-level test of #164: the player opens the sign-in link on the phone they
// play on, so the app goes straight to the game. Every result of the link
// must show there. Only Firebase and the services are mocked.
vi.mock('./services/emailLink', () => ({ completeEmailLink: vi.fn(), sendEmailLink: vi.fn() }));
vi.mock('./services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/task.service')>()),
  getTasksByEvent: vi.fn(async () => []),
}));
vi.mock('./services/event.service', () => ({ getEventById: vi.fn().mockResolvedValue(null) }));
vi.mock('./services/firebase.service', () => ({
  getFirebaseFirestore: vi.fn(() => ({})),
  getFirebaseAuth: vi.fn(() => ({ currentUser: null })),
}));
vi.mock('./hooks/useAuthSession', () => ({ useAuthSession: () => ({ status: 'game', logout: vi.fn() }) }));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn(() => ({})),
  onSnapshot: vi.fn(() => () => {}),
}));

let link = 0;
function openLink() {
  // Each test opens its own link (the hook handles one address once)
  window.history.pushState(null, '', `/?mode=signIn&oobCode=code-${++link}`);
  return render(
    <MemoryRouter initialEntries={['/tasks']}>
      <App />
    </MemoryRouter>,
  );
}

describe('App opened from an email sign-in link while in the game', () => {
  beforeEach(() => {
    useTaskStore.setState(useTaskStore.getInitialState());
    useAuthStore.setState({
      isAuthenticated: true,
      team: { id: 't', eventId: 'e', tenantId: 'x', teamName: 'Spree Squad', score: 0, completedTaskIds: [] } as never,
      tenant: { id: 'x', name: 'Rally' } as never,
      error: null,
    });
  });

  it.each([
    ['saved', /email is saved/i],
    ['expired', /expired or was already used/i],
    ['wrong-email', /does not match the sign-in link/i],
    ['email-in-use', /already belongs to another player account/i],
    ['other-device', /open this link on the phone you play on/i],
  ] as const)('shows the result %s', async (result, message) => {
    vi.mocked(completeEmailLink).mockResolvedValue(result);
    openLink();
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('shows when the link could not be used at all', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(completeEmailLink).mockRejectedValue(new Error('network'));
    openLink();
    expect(await screen.findByText(/could not sign in with this link/i)).toBeInTheDocument();
  });

  it('says that progress is not saved when the email belongs to another account', async () => {
    vi.mocked(completeEmailLink).mockResolvedValue('email-in-use');
    openLink();
    expect(await screen.findByText(/not added to this one/i)).toBeInTheDocument();
  });
});
