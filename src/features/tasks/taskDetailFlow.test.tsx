import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../../../shared/schema';
import { useAuthStore } from '../../store/authStore';
import { useTaskStore } from '../../store/taskStore';
import { submitTask } from '../../services/submission.service';
import { TaskDetail } from './TaskDetail';

// #155: the real TaskSubmission runs inside the detail; only the cameras and the services are mocked
const photo = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
vi.mock('../submissions/CameraCapture', () => ({
  CameraCapture: ({ onCapture }: { onCapture: (file: File) => void }) => (
    <button type="button" onClick={() => onCapture(photo)}>Capture</button>
  ),
}));
vi.mock('../submissions/VideoCapture', () => ({
  VideoCapture: ({ onCapture }: { onCapture: (file: File) => void }) => (
    <button type="button" onClick={() => onCapture(photo)}>Capture</button>
  ),
}));
vi.mock('../../services/storage.service', () => ({ uploadImage: vi.fn(), uploadVideo: vi.fn() }));
vi.mock('../../services/submission.service', () => ({ submitTask: vi.fn() }));

const gatePlace = { lat: 52.5163, lng: 13.3777 };
const gate = { id: 'gate', title: 'Gate', description: 'Photo of the gate', type: 'PHOTO', points: 80, isActive: true } as Task;
const tower = { id: 'tower', title: 'Tower', description: 'Photo of the tower', type: 'PHOTO', points: 50, isActive: true } as Task;
const clip = { id: 'clip', title: 'Dance', description: 'Film a dance', type: 'VIDEO', points: 40, isActive: true } as Task;
const checkIn = { id: 'here', title: 'Fountain', description: '', type: 'GPS', points: 30, isActive: true, coordinates: gatePlace, radius: 50 } as Task;
const farCheckIn = { ...checkIn, id: 'far', title: 'Far fountain', coordinates: { lat: 52.53, lng: 13.4 } } as Task;
const quiz = { id: 'q1', title: 'Year', description: 'What year?', type: 'QUIZ', quizType: 'text', points: 30, isActive: true } as Task;

const atTheGate = { coords: { latitude: gatePlace.lat, longitude: gatePlace.lng, accuracy: 5 } } as GeolocationPosition;
let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  vi.stubGlobal('navigator', {
    ...navigator,
    geolocation: {
      getCurrentPosition: (ok: PositionCallback) => ok(atTheGate),
      watchPosition: (ok: PositionCallback) => {
        ok(atTheGate);
        return 1;
      },
      clearWatch: () => {},
    },
  });
  useAuthStore.setState({
    isAuthenticated: true,
    team: { id: 'team', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
    tenant: { id: 'x', name: 'Rally' } as never,
  });
  useTaskStore.setState({ selectedTask: null, notice: null, quizProgress: {}, uploadingTaskId: null });
  // As the real service: the server scored it and the re-read team lists the task as done
  vi.mocked(submitTask).mockReset().mockImplementation(async ({ task, team }) => ({
    outcome: 'completed',
    pointsAwarded: task.points,
    isFuzzyMatch: false,
    team: { ...team, score: team.score + task.points, completedTaskIds: [...team.completedTaskIds, task.id] },
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const open = (task: Task) => act(() => useTaskStore.setState({ selectedTask: task }));
const waitForTimers = () => act(async () => { vi.advanceTimersByTime(3000); });

describe('After a successful submit', () => {
  it.each([
    ['photo', gate, 'Take photo'],
    ['video', clip, 'Record video'],
    ['check-in', checkIn, 'Check in'],
  ])('shows the success screen for a %s, then closes the detail', async (_kind, task, action) => {
    open(task);
    render(<TaskDetail />);
    await user.click(screen.getByRole('button', { name: action }));
    await user.click(await screen.findByRole('button', { name: 'Capture' }));

    expect(await screen.findByText('Task Completed!')).toBeInTheDocument();
    await waitForTimers();
    expect(useTaskStore.getState().selectedTask).toBeNull();
    expect(useTaskStore.getState().notice).toMatch(/^Sent!/);
  });

  it('shows "Correct!" for a quiz, then closes the detail', async () => {
    open(quiz);
    render(<TaskDetail />);
    await user.click(screen.getByRole('button', { name: 'Answer quiz' }));
    await user.type(screen.getByRole('textbox'), '1989');
    await user.click(screen.getByRole('button', { name: 'Check answer' }));

    expect(await screen.findByText(/Correct!/)).toBeInTheDocument();
    await waitForTimers();
    expect(useTaskStore.getState().selectedTask).toBeNull();
  });

  it('opens the next task on its detail sheet, not straight in the camera', async () => {
    open(gate);
    render(<TaskDetail />);
    await user.click(screen.getByRole('button', { name: 'Take photo' }));
    await user.click(screen.getByRole('button', { name: 'Capture' }));
    await waitForTimers();

    open(tower);
    expect(screen.getByRole('dialog', { name: 'Tower' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Capture' })).not.toBeInTheDocument();
  });

  it('shows the too-far gate on the next check-in', async () => {
    open(gate);
    render(<TaskDetail />);
    await user.click(screen.getByRole('button', { name: 'Take photo' }));
    await user.click(screen.getByRole('button', { name: 'Capture' }));
    await waitForTimers();

    open(farCheckIn);
    expect(screen.getByRole('dialog', { name: 'Far fountain' })).toBeInTheDocument();
    expect(screen.getByText('Too far away')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check in' })).toBeDisabled();
  });

  it('opens the finished task in its done state', async () => {
    open(gate);
    render(<TaskDetail />);
    await user.click(screen.getByRole('button', { name: 'Take photo' }));
    await user.click(screen.getByRole('button', { name: 'Capture' }));
    await waitForTimers();

    open(gate);
    expect(screen.getByRole('dialog', { name: 'Gate' })).toBeInTheDocument();
    expect(screen.getByText('80 pts earned')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Take photo' })).not.toBeInTheDocument();
  });
});

describe('Back during capture', () => {
  it('shows the detail of the next task opened', async () => {
    open(gate);
    render(<TaskDetail />);
    await user.click(screen.getByRole('button', { name: 'Take photo' }));
    expect(screen.getByRole('button', { name: 'Capture' })).toBeInTheDocument();

    // The phone's back button: TaskUrlSync clears the open task
    open(null as unknown as Task);
    open(tower);
    expect(screen.getByRole('dialog', { name: 'Tower' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Capture' })).not.toBeInTheDocument();
  });

  it('shows the detail again when the same task is reopened', async () => {
    open(gate);
    render(<TaskDetail />);
    await user.click(screen.getByRole('button', { name: 'Take photo' }));

    open(null as unknown as Task);
    open(gate);
    expect(screen.getByRole('dialog', { name: 'Gate' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Capture' })).not.toBeInTheDocument();
  });

  it('shows a task done elsewhere in its done state', async () => {
    useAuthStore.setState({ team: { id: 'team', eventId: 'e', tenantId: 'x', score: 50, completedTaskIds: ['tower'] } as never });
    open(gate);
    render(<TaskDetail />);
    await user.click(screen.getByRole('button', { name: 'Take photo' }));

    open(null as unknown as Task);
    open(tower);
    expect(screen.getByRole('dialog', { name: 'Tower' })).toBeInTheDocument();
    expect(screen.getByText('50 pts earned')).toBeInTheDocument();
  });
});

// #171 item 11: hints can't be bought yet, so no button pretends they can
describe('Hints', () => {
  it('has no Unlock button that does nothing, and says hints are not available yet', () => {
    open({ ...gate, hints: [{ id: 'h1', text: 'Look up', cost: 20 }] } as Task);
    render(<TaskDetail />);
    expect(screen.queryByRole('button', { name: /unlock/i })).not.toBeInTheDocument();
    expect(screen.getByText("Hints can't be unlocked yet.")).toBeInTheDocument();
    expect(screen.queryByText('Look up')).not.toBeInTheDocument();
  });
});
