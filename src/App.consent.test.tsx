import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from './store/authStore';
import { useEventStore } from './store/eventStore';
import { useTaskStore } from './store/taskStore';
import App from './App';

// Review of #124: the consent dialog at App level. Firebase and the services are mocked.
const session = vi.hoisted(() => ({ status: 'game' as 'loading' | 'join' | 'game' }));
const consent = vi.hoisted(() => ({ version: null as string | undefined | null, teamIds: [] as (string | undefined)[] }));

vi.mock('./services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/task.service')>()),
  getTasksByEvent: vi.fn().mockResolvedValue([]),
}));
vi.mock('./services/event.service', () => ({ getEventById: vi.fn().mockResolvedValue(null) }));
vi.mock('./services/firebase.service', () => ({ getFirebaseFirestore: vi.fn(() => ({})), getFirebaseAuth: vi.fn(() => ({ currentUser: null })) }));
vi.mock('./hooks/useAuthSession', () => ({ useAuthSession: () => ({ status: session.status, logout: vi.fn(), recheckTeam: vi.fn() }) }));
vi.mock('./hooks/useConsentVersion', () => ({
  useConsentVersion: (teamId: string | undefined) => {
    consent.teamIds.push(teamId);
    return consent.version;
  },
}));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn(() => ({})),
  onSnapshot: vi.fn(() => () => {}),
}));

function renderApp() {
  return render(
    <MemoryRouter initialEntries={['/tasks']}>
      <App />
    </MemoryRouter>,
  );
}

describe('App and the consent dialog', () => {
  beforeEach(() => {
    session.status = 'game';
    consent.version = null;
    consent.teamIds = [];
    useTaskStore.setState(useTaskStore.getInitialState());
    useEventStore.setState(useEventStore.getInitialState());
    useAuthStore.setState({
      isAuthenticated: true,
      team: { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
      tenant: { id: 'x', name: 'Rally' } as never,
    });
  });

  it('shows the dialog instead of the game, so no nav or sheet can cover its button', () => {
    consent.version = 'old-version';
    renderApp();
    expect(screen.getByRole('dialog', { name: 'We updated our terms' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('shows the game when the accepted version is current', async () => {
    const { CONSENT_VERSION } = await import('../shared/legal');
    consent.version = CONSENT_VERSION;
    renderApp();
    expect(screen.queryByRole('dialog', { name: 'We updated our terms' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('navigation').length).toBeGreaterThan(0);
  });

  it('starts watching the member record only once the session has settled on the game', () => {
    session.status = 'loading';
    renderApp();
    expect(consent.teamIds.every((id) => id === undefined)).toBe(true);
  });
});
