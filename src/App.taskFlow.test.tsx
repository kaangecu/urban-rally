import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from './types/schema';
import { useAuthStore } from './store/authStore';
import { useEventStore } from './store/eventStore';
import { useMapStore } from './store/mapStore';
import { useTaskStore } from './store/taskStore';
import { getTasksByEvent } from './services/task.service';
import { submitTask } from './services/submission.service';
import App from './App';

// #155 at App level: a task opened from its link finishes and closes, and reopens in its done state
const photo = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
vi.mock('./features/submissions/CameraCapture', () => ({
  CameraCapture: ({ onCapture }: { onCapture: (file: File) => void }) => (
    <button type="button" onClick={() => onCapture(photo)}>Capture</button>
  ),
}));
vi.mock('./services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./services/task.service')>()),
  getTasksByEvent: vi.fn(),
}));
vi.mock('./services/submission.service', () => ({ submitTask: vi.fn() }));
vi.mock('./services/event.service', () => ({ getEventById: vi.fn().mockResolvedValue(null) }));
vi.mock('./services/firebase.service', () => ({ getFirebaseFirestore: vi.fn(() => ({})) }));
vi.mock('./hooks/useAuthSession', () => ({ useAuthSession: () => ({ status: 'game', logout: vi.fn() }) }));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn(() => ({})),
  onSnapshot: vi.fn(() => () => {}),
}));

const task = { id: 'task-a', title: 'Find the fountain', description: 'Photo of it', type: 'PHOTO', points: 20, isActive: true } as Task;

describe('A task opened at /tasks/<id>', () => {
  beforeEach(() => {
    vi.mocked(getTasksByEvent).mockReset().mockResolvedValue([task]);
    vi.mocked(submitTask).mockReset().mockImplementation(async ({ team }) => ({
      outcome: 'completed',
      pointsAwarded: 20,
      isFuzzyMatch: false,
      team: { ...team, score: 20, completedTaskIds: ['task-a'] },
    }));
    useTaskStore.setState(useTaskStore.getInitialState());
    useEventStore.setState(useEventStore.getInitialState());
    useMapStore.setState(useMapStore.getInitialState());
    useAuthStore.setState({
      isAuthenticated: true,
      team: { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
      tenant: { id: 'x', name: 'Rally' } as never,
    });
  });

  it('shows the success screen, closes, and reopens in its done state', async () => {
    render(
      <MemoryRouter initialEntries={['/tasks/task-a']}>
        <App />
      </MemoryRouter>,
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Take photo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Capture' }));
    expect(await screen.findByText('Task Completed!')).toBeInTheDocument();

    await waitFor(() => expect(screen.queryByText('Task Completed!')).not.toBeInTheDocument(), { timeout: 3000 });
    expect(useTaskStore.getState().selectedTask).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Find the fountain' })).not.toBeInTheDocument();

    useTaskStore.getState().setSelectedTask(task);
    expect(await screen.findByRole('dialog', { name: 'Find the fountain' })).toBeInTheDocument();
    expect(screen.getByText('20 pts earned')).toBeInTheDocument();
  });
});
