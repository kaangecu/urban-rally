import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { Task, Team, Tenant } from '../shared/schema';
import { useAuthStore } from './store/authStore';
import App from './App';

// App-level test of opening the app cold with a team on the account (review of #110):
// the store is empty, Firebase restores the session, and the teamId claim names the team.
// Only Firebase and the services are mocked; useAuthSession and the screens are real.
const team = { id: 't', eventId: 'e', tenantId: 'x', teamName: 'Spree Squad', score: 0, completedTaskIds: [] } as unknown as Team;
const tenant = { id: 'x', name: 'Rally' } as Tenant;
const task = { id: 'task-a', title: 'Find the fountain', type: 'PHOTO', points: 20, isActive: true } as Task;

vi.mock('firebase/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/auth')>()),
  onAuthStateChanged: (_auth: unknown, listener: (user: object) => void) => {
    listener({ uid: 'u1', isAnonymous: true });
    return () => {};
  },
  getIdTokenResult: vi.fn().mockResolvedValue({ claims: { teamId: 't' } }),
}));
vi.mock('./services/firebase.service', () => ({
  getFirebaseAuth: vi.fn(() => ({ currentUser: { isAnonymous: true } })),
  getFirebaseFirestore: vi.fn(() => ({})),
}));
vi.mock('./services/team.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/team.service')>()),
  loadTeam: vi.fn(async () => ({ team, tenant })),
}));
vi.mock('./services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/task.service')>()),
  getTasksByEvent: vi.fn(async () => [task]),
}));
vi.mock('./services/event.service', () => ({ getEventById: vi.fn().mockResolvedValue(null) }));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn(() => ({})),
  onSnapshot: vi.fn(() => () => {}),
}));

describe('App opened cold with a team on the account', () => {
  it('loads the team from the claim and shows its task list at /tasks', async () => {
    useAuthStore.setState({ team: null, tenant: null });
    render(
      <MemoryRouter initialEntries={['/tasks']}>
        <App />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Find the fountain')).toBeInTheDocument();
    expect(screen.getByText('Spree Squad')).toBeInTheDocument();
    expect(useAuthStore.getState().team?.id).toBe('t');
  });
});
