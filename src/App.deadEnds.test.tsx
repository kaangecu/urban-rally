import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from '../shared/schema';
import { useAuthStore } from './store/authStore';
import { useEventStore } from './store/eventStore';
import { useMapStore } from './store/mapStore';
import { useTaskStore } from './store/taskStore';
import { getEventById } from './services/event.service';
import App from './App';

// App-level tests: the real screens render, only Firebase and the services are mocked
vi.mock('./services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/task.service')>()),
  getTasksByEvent: vi.fn().mockResolvedValue([]),
}));
vi.mock('./services/event.service', () => ({ getEventById: vi.fn() }));
vi.mock('./services/firebase.service', () => ({ getFirebaseFirestore: vi.fn(() => ({})) }));
let status: 'join' | 'game' = 'game';
vi.mock('./hooks/useAuthSession', () => ({ useAuthSession: () => ({ status, logout: vi.fn() }) }));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn(() => ({})),
  onSnapshot: vi.fn(() => () => {}),
}));

const event = { id: 'e', name: 'Welcome Week', startDate: new Date(Date.now() - 3600e3), endDate: new Date(Date.now() + 3600e3) } as Event;
const team = { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [], accessCode: 'GOOD2345', teamName: 'Spree Squad' } as never;
const tenant = { id: 'x', name: 'Rally' } as never;

function Path() {
  return <p data-testid="path">{useLocation().pathname}</p>;
}
function renderAppAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Path />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  status = 'game';
  useTaskStore.setState(useTaskStore.getInitialState());
  useEventStore.setState(useEventStore.getInitialState());
  useMapStore.setState(useMapStore.getInitialState());
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('App when the event read fails', () => {
  it('reads the event again, so the header gets the event name without a reload', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    vi.mocked(getEventById).mockReset().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(event);
    useAuthStore.setState({ isAuthenticated: true, team, tenant });

    renderAppAt('/tasks');
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(screen.queryByText('Welcome Week')).not.toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(screen.getByText('Welcome Week')).toBeInTheDocument();
  });
});

describe('App and /organiser', () => {
  it('sends a player who opens /organiser to the task list', async () => {
    vi.mocked(getEventById).mockReset().mockResolvedValue(event);
    useAuthStore.setState({ isAuthenticated: true, team, tenant });
    renderAppAt('/organiser');

    expect(await screen.findByTestId('path')).toHaveTextContent(/^\/tasks$/);
    expect(screen.queryByRole('heading', { name: 'Organiser dashboard' })).not.toBeInTheDocument();
  });
});

describe('App after joining from a join link with a wrong code', () => {
  it("doesn't say the player is already in a team after they fixed the code and joined", async () => {
    vi.mocked(getEventById).mockReset().mockResolvedValue(event);
    status = 'join';
    useAuthStore.setState({ isAuthenticated: false, team: null, tenant: null });
    renderAppAt('/join/WRONG234');

    // The player corrected the code on the form and joined team GOOD2345
    status = 'game';
    act(() => useAuthStore.setState({ isAuthenticated: true, team, tenant }));

    expect(await screen.findByTestId('path')).toHaveTextContent(/^\/tasks$/);
    expect(useTaskStore.getState().notice).toBeNull();
  });
});
