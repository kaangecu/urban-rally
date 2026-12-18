import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../../../shared/schema';
import { getTasksByEvent } from '../../services/task.service';
import { useAuthStore } from '../../store/authStore';
import { useTaskStore } from '../../store/taskStore';
import { TaskList } from './TaskList';

vi.mock('../../services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/task.service')>()),
  getTasksByEvent: vi.fn(),
}));

const loadTasks = vi.mocked(getTasksByEvent);
const task = { id: 'a', title: 'Task a', type: 'PHOTO', points: 50, isActive: true } as Task;
const team = { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] };

describe('TaskList reads the tasks once per event', () => {
  beforeEach(() => {
    loadTasks.mockReset();
    loadTasks.mockResolvedValue([task]);
    useAuthStore.setState({ isAuthenticated: true, team: team as never, tenant: { id: 'x', name: 'Rally' } as never });
    useTaskStore.setState(useTaskStore.getInitialState());
  });

  it("doesn't read the tasks again when the team's score changes", async () => {
    render(<TaskList />);
    expect(await screen.findByText('Task a')).toBeInTheDocument();

    // useTeamSync puts a new team object in the store on every snapshot
    act(() => useAuthStore.setState({ team: { ...team, score: 50, completedTaskIds: ['a'] } as never }));
    expect(loadTasks).toHaveBeenCalledTimes(1);
  });

  it("doesn't read the tasks again when the list opens a second time (map and back)", async () => {
    const first = render(<TaskList />);
    expect(await screen.findByText('Task a')).toBeInTheDocument();
    first.unmount();

    render(<TaskList />);
    expect(await screen.findByText('Task a')).toBeInTheDocument();
    expect(loadTasks).toHaveBeenCalledTimes(1);
  });

  it('reads the tasks of a new event', async () => {
    render(<TaskList />);
    expect(await screen.findByText('Task a')).toBeInTheDocument();

    act(() => useAuthStore.setState({ team: { ...team, eventId: 'e2' } as never }));
    await vi.waitFor(() => expect(loadTasks).toHaveBeenCalledTimes(2));
    expect(loadTasks).toHaveBeenLastCalledWith('e2', 'x');
  });
});
