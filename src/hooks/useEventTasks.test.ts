import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../../shared/schema';
import { useAuthStore } from '../store/authStore';
import { useTaskStore } from '../store/taskStore';
import { getTasksByEvent } from '../services/task.service';
import { useEventTasks } from './useEventTasks';

vi.mock('../services/task.service', () => ({ getTasksByEvent: vi.fn() }));

const task = { id: 'task-a', title: 'Task a', type: 'PHOTO', points: 20, isActive: true } as Task;

describe('useEventTasks', () => {
  beforeEach(() => {
    vi.mocked(getTasksByEvent).mockReset().mockResolvedValue([task]);
    useTaskStore.setState(useTaskStore.getInitialState());
    useAuthStore.setState({
      isAuthenticated: true,
      team: { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
      tenant: { id: 'x', name: 'Rally' } as never,
    });
  });

  it("reads the team's event tasks into the store, whichever screen opens first", async () => {
    renderHook(() => useEventTasks());

    await waitFor(() => expect(useTaskStore.getState().isLoading).toBe(false));
    expect(getTasksByEvent).toHaveBeenCalledWith('e', 'x');
    expect(useTaskStore.getState().tasks).toEqual([task]);
    expect(useTaskStore.getState().tasksEventId).toBe('e');
  });

  it('does not read them again for the same event', async () => {
    useTaskStore.setState({ tasks: [task], tasksEventId: 'e', isLoading: false });
    renderHook(() => useEventTasks());
    expect(getTasksByEvent).not.toHaveBeenCalled();
  });

  it('shows an error when the read fails', async () => {
    vi.mocked(getTasksByEvent).mockRejectedValue(new Error('offline'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderHook(() => useEventTasks());
    await waitFor(() => expect(useTaskStore.getState().error).toMatch(/Failed to load tasks/));
  });
});
