import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../../../shared/schema';
import { useAuthStore } from '../../store/authStore';
import { useMapStore } from '../../store/mapStore';
import { useTaskStore } from '../../store/taskStore';
import { TaskDetail } from './TaskDetail';
import { TaskList } from './TaskList';

const quiz = { id: 'a', title: 'River', description: '', type: 'QUIZ', points: 50, isActive: true } as Task;
const photo = { id: 'b', title: 'Gate', description: '', type: 'PHOTO', points: 80, isActive: true } as Task;

vi.mock('../../services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/task.service')>()),
  getTasksByEvent: vi.fn(async () => [quiz, photo]),
}));

// The quiz was answered with a typo: 47 of its 50 points
const team = { id: 't', eventId: 'e', tenantId: 'x', score: 47, completedTaskIds: ['a'], taskPoints: { a: 47 } };

beforeEach(() => {
  useAuthStore.setState({ isAuthenticated: true, team: team as never, tenant: { id: 'x', name: 'Rally' } as never });
  useTaskStore.setState({ tasks: [], filter: 'completed', selectedTask: null });
  useMapStore.setState({ userLocation: null });
});

describe('Points a task earned (#168)', () => {
  it('the task card and the progress line show the points awarded, not the task\'s full points', async () => {
    render(<TaskList />);
    expect(await screen.findByText('1 / 2 tasks · 47 / 130 pts')).toBeInTheDocument();
    expect(screen.getByText('47 pts earned')).toBeInTheDocument();
  });

  it('the task detail shows the points awarded', () => {
    useTaskStore.setState({ selectedTask: quiz });
    render(<TaskDetail />);
    expect(screen.getByText('47 pts earned')).toBeInTheDocument();
  });

  it('recordCompletion keeps the points it was given for that task', () => {
    useAuthStore.getState().recordCompletion('b', 76);
    expect(useAuthStore.getState().team!.taskPoints).toEqual({ a: 47, b: 76 });
  });
});

describe('pointsEarned (#168), used by the map popup too', () => {
  it('is the points awarded, or the task\'s points for a team saved before points were kept per task', async () => {
    const { pointsEarned } = await import('../../services/task.service');
    expect(pointsEarned(team as never, quiz)).toBe(47);
    expect(pointsEarned({ ...team, taskPoints: undefined } as never, quiz)).toBe(50);
  });
});
