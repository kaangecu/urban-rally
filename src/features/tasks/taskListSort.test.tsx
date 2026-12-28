import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../../../shared/schema';
import { useAuthStore } from '../../store/authStore';
import { useMapStore } from '../../store/mapStore';
import { useTaskStore } from '../../store/taskStore';
import { TaskList } from './TaskList';

// x and y are 111 m apart on a north-south line
const x = { id: 'x', title: 'Task x', type: 'PHOTO', points: 20, isActive: true, coordinates: { lat: 52.52, lng: 13.4 } } as Task;
const y = { id: 'y', title: 'Task y', type: 'PHOTO', points: 20, isActive: true, coordinates: { lat: 52.521, lng: 13.4 } } as Task;

vi.mock('../../services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/task.service')>()),
  getTasksByEvent: vi.fn(async () => [x, y]),
}));

const order = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
const at = (lat: number) => act(() => useMapStore.setState({ userLocation: { lat, lng: 13.4 } }));

describe('TaskList order while the player walks', () => {
  beforeEach(() => {
    useAuthStore.setState({
      isAuthenticated: true,
      team: { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
      tenant: { id: 'x', name: 'Rally' } as never,
    });
    useTaskStore.setState({ ...useTaskStore.getInitialState(), tasks: [x, y], tasksEventId: 'e', isLoading: false, filter: 'all' });
    useMapStore.setState({ userLocation: { lat: 52.52045, lng: 13.4 } }); // x 50 m, y 61 m
  });

  it('keeps the cards in place for a small GPS change', async () => {
    render(<TaskList />);
    await screen.findByText('Task x');
    expect(order()).toEqual(['Task x', 'Task y']);

    at(52.52063); // about 20 m on: y is now nearer
    expect(order()).toEqual(['Task x', 'Task y']);
  });

  it('re-sorts once the player has really moved', async () => {
    render(<TaskList />);
    await screen.findByText('Task x');

    at(52.524); // about 400 m on
    expect(order()).toEqual(['Task y', 'Task x']);
  });
});
