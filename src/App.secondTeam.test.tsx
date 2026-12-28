import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { Task, Team, Tenant } from '../shared/schema';
import { useAuthStore } from './store/authStore';
import App from './App';

// App-level test of #167: logout empties Firestore's cache, and a second team
// can then join and play on the same phone without a reload. Only Firebase and
// the services are mocked; useAuthSession, the stores and the screens are real.
const teamA = { id: 'team-a', eventId: 'e', tenantId: 'x', teamName: 'Spree Squad', accessCode: 'AAAA2345', score: 0, completedTaskIds: [] } as unknown as Team;
const teamB = { id: 'team-b', eventId: 'e', tenantId: 'x', teamName: 'Harbour Crew', accessCode: 'BBBB2345', score: 0, completedTaskIds: [] } as unknown as Team;
const tenant = { id: 'x', name: 'Rally', isActive: true } as Tenant;
const task = { id: 'task-a', title: 'Find the fountain', type: 'PHOTO', points: 20, isActive: true } as Task;

const fb = vi.hoisted(() => ({
  listener: null as ((user: object | null) => void) | null,
  claims: { teamId: 'team-a' } as Record<string, unknown>,
  clearFirestoreCache: vi.fn(async () => {}),
}));

vi.mock('firebase/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/auth')>()),
  onAuthStateChanged: (_auth: unknown, listener: (user: object | null) => void) => {
    fb.listener = listener;
    listener({ uid: 'u1', isAnonymous: false });
    return () => {};
  },
  signOut: vi.fn(async () => fb.listener?.(null)),
  getIdTokenResult: vi.fn(async () => ({ claims: fb.claims })),
}));
vi.mock('./services/firebase.service', () => ({
  getFirebaseAuth: vi.fn(() => ({ currentUser: { isAnonymous: false } })),
  getFirebaseFirestore: vi.fn(() => ({})),
  clearFirestoreCache: fb.clearFirestoreCache,
}));
vi.mock('./services/team.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/team.service')>()),
  loadTeam: vi.fn(async (id: string) => ({ team: id === 'team-a' ? teamA : teamB, tenant })),
  // joinTeam signs in a new anonymous player and sets the claim
  joinTeamWithCode: vi.fn(async () => {
    fb.claims = { teamId: 'team-b' };
    fb.listener?.({ uid: 'u2', isAnonymous: true });
    return { team: teamB, tenant };
  }),
}));
vi.mock('./services/tenant.service', () => ({ applyTenantTheme: vi.fn() }));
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

describe('App after logout on a shared phone', () => {
  it('empties the cache, and a second team joins and plays without a reload', async () => {
    const user = userEvent.setup();
    useAuthStore.setState({ team: teamA, tenant });
    render(
      <MemoryRouter initialEntries={['/tasks']}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Spree Squad')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Team menu' }));
    await user.click(screen.getByRole('button', { name: /log out/i }));
    await vi.waitFor(() => expect(fb.clearFirestoreCache).toHaveBeenCalledOnce());

    await user.type(await screen.findByLabelText(/team access code/i), 'bbbb2345');
    await user.click(screen.getByRole('button', { name: /continue/i }));
    await user.type(await screen.findByLabelText(/display name/i), 'Bo');
    await user.click(screen.getByRole('button', { name: /continue/i }));
    await screen.findByLabelText(/email/i);
    await user.click(screen.getByRole('button', { name: /continue/i }));
    const [terms, privacy] = await screen.findAllByRole('checkbox');
    await user.click(terms);
    await user.click(privacy);
    await act(() => user.click(screen.getByRole('button', { name: /^join$/i })));

    expect(await screen.findByText('Harbour Crew')).toBeInTheDocument();
    expect(await screen.findByText('Find the fountain')).toBeInTheDocument();
  });
});
