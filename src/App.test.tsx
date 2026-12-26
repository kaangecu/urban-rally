import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from './types/schema';
import { useAuthStore } from './store/authStore';
import { useEventStore } from './store/eventStore';
import { useMapStore } from './store/mapStore';
import { useTaskStore } from './store/taskStore';
import { getTasksByEvent } from './services/task.service';
import App from './App';

// App-level test: the real screens render, only Firebase and the services are mocked
vi.mock('./services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/task.service')>()),
  getTasksByEvent: vi.fn(),
}));
vi.mock('./services/event.service', () => ({ getEventById: vi.fn().mockResolvedValue(null) }));
vi.mock('./services/firebase.service', () => ({ getFirebaseFirestore: vi.fn(() => ({})), getFirebaseAuth: vi.fn(() => ({ currentUser: null })) }));
// Signed in as far as Firebase is concerned (A1: the app follows Firebase's auth state)
vi.mock('./hooks/useAuthSession', () => ({ useAuthSession: () => ({ status: 'game', logout: vi.fn() }) }));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn(() => ({})),
  onSnapshot: vi.fn(() => () => {}),
}));

const task = {
  id: 'task-a',
  title: 'Find the fountain',
  type: 'PHOTO',
  points: 20,
  isActive: true,
  coordinates: { lat: 50.08, lng: 14.42 },
} as Task;

function renderAppAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('App on a cold start', () => {
  beforeEach(() => {
    vi.mocked(getTasksByEvent).mockReset().mockResolvedValue([task]);
    useTaskStore.setState(useTaskStore.getInitialState());
    useEventStore.setState(useEventStore.getInitialState());
    useMapStore.setState(useMapStore.getInitialState());
    useAuthStore.setState({
      isAuthenticated: true,
      team: { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
      tenant: { id: 'x', name: 'Rally' } as never,
    });
  });

  it('reads the tasks when the first screen is the map, without a visit to the list', async () => {
    renderAppAt('/map');

    await waitFor(() => expect(useTaskStore.getState().tasks).toEqual([task]));
    expect(getTasksByEvent).toHaveBeenCalledWith('e', 'x');
    expect(screen.queryByText('Find the fountain')).not.toBeInTheDocument();
  });

  it('reads the tasks once when the first screen is a task link', async () => {
    renderAppAt('/tasks/task-a');

    await waitFor(() => expect(useTaskStore.getState().selectedTask?.id).toBe('task-a'));
    expect(getTasksByEvent).toHaveBeenCalledTimes(1);
  });
});
