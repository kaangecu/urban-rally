import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { Team, Tenant } from '../shared/schema';
import { useAuthStore } from './store/authStore';
import App from './App';

// App-level test of #163: the session ends while the team is still being read
// from the claim. Only Firebase and the services are mocked; useAuthSession,
// the stores and the screens are real.
const team = { id: 't', eventId: 'e', tenantId: 'x', teamName: 'Spree Squad', score: 0, completedTaskIds: [] } as unknown as Team;
const tenant = { id: 'x', name: 'Rally' } as Tenant;

const session = vi.hoisted(() => ({
  listener: null as ((user: object | null) => void) | null,
  land: null as ((value: unknown) => void) | null,
}));

vi.mock('firebase/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/auth')>()),
  onAuthStateChanged: (_auth: unknown, listener: (user: object | null) => void) => {
    session.listener = listener;
    return () => {};
  },
  getIdTokenResult: vi.fn().mockResolvedValue({ claims: { teamId: 't' } }),
}));
vi.mock('./services/firebase.service', () => ({
  getFirebaseAuth: vi.fn(() => ({ currentUser: null })),
  getFirebaseFirestore: vi.fn(() => ({})),
}));
vi.mock('./services/team.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/team.service')>()),
  loadTeam: vi.fn(() => new Promise((resolve) => (session.land = resolve))),
}));
vi.mock('./services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/task.service')>()),
  getTasksByEvent: vi.fn(async () => []),
}));
vi.mock('./services/event.service', () => ({ getEventById: vi.fn().mockResolvedValue(null) }));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn(() => ({})),
  onSnapshot: vi.fn(() => () => {}),
}));

describe('App when the session ends during the team read', () => {
  it('shows the join screen, not the old team without a header', async () => {
    useAuthStore.setState({ team: null, tenant: null });
    render(
      <MemoryRouter initialEntries={['/tasks']}>
        <App />
      </MemoryRouter>,
    );
    await act(async () => session.listener?.({ uid: 'u1', isAnonymous: false }));
    await vi.waitFor(() => expect(session.land).not.toBeNull());

    await act(async () => session.listener?.(null));
    await act(async () => session.land?.({ team, tenant }));

    expect(await screen.findByPlaceholderText(/BERLIN2025/)).toBeInTheDocument();
    expect(screen.queryByText('Spree Squad')).not.toBeInTheDocument();
    expect(useAuthStore.getState().team).toBeNull();
  });
});
