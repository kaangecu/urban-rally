import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event, Task } from '../../../shared/schema';
import { getTasksByEvent } from '../../services/task.service';
import { useAuthStore } from '../../store/authStore';
import { useEventStore } from '../../store/eventStore';
import { useTaskStore } from '../../store/taskStore';
import { useEventTasks, TASK_REFRESH_MS } from './useEventTasks';

vi.mock('../../services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/task.service')>()),
  getTasksByEvent: vi.fn(),
}));

const read = vi.mocked(getTasksByEvent);
const task = (id: string) => ({ id, title: id, type: 'PHOTO', points: 10, isActive: true }) as Task;
const team = { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] };

function Probe() {
  useEventTasks();
  return null;
}

let visibility: DocumentVisibilityState = 'visible';

describe('useEventTasks', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    read.mockReset();
    read.mockResolvedValue([task('a')]);
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    useAuthStore.setState({ isAuthenticated: true, team: team as never, tenant: { id: 'x' } as never });
    useTaskStore.setState(useTaskStore.getInitialState());
    useEventStore.setState(useEventStore.getInitialState());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads the tasks once to start with', async () => {
    render(<Probe />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(read).toHaveBeenCalledOnce();
    expect(useTaskStore.getState().tasks.map((t) => t.id)).toEqual(['a']);
  });

  it('reads them again every few minutes, without the loading state', async () => {
    render(<Probe />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    read.mockResolvedValue([task('a'), task('b')]);

    await act(() => vi.advanceTimersByTimeAsync(TASK_REFRESH_MS));

    expect(read).toHaveBeenCalledTimes(2);
    expect(useTaskStore.getState().isLoading).toBe(false);
    expect(useTaskStore.getState().tasks.map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('keeps the tasks it has when a refresh fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<Probe />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    read.mockRejectedValue(new Error('offline'));

    await act(() => vi.advanceTimersByTimeAsync(TASK_REFRESH_MS));

    expect(useTaskStore.getState().tasks.map((t) => t.id)).toEqual(['a']);
    expect(useTaskStore.getState().error).toBeNull();
  });

  it("doesn't read while the app is in the background", async () => {
    render(<Probe />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    visibility = 'hidden';

    await act(() => vi.advanceTimersByTimeAsync(TASK_REFRESH_MS));

    expect(read).toHaveBeenCalledOnce();
  });

  it('reads them again when the event starts', async () => {
    const start = new Date(Date.now() + 60_000);
    useEventStore.setState({ event: { id: 'e', name: 'W', startDate: start } as Event });
    read.mockResolvedValue([]);
    render(<Probe />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    read.mockResolvedValue([task('a')]);

    await act(() => vi.advanceTimersByTimeAsync(60_000));

    expect(read).toHaveBeenCalledTimes(2);
    expect(useTaskStore.getState().tasks.map((t) => t.id)).toEqual(['a']);
  });

  it('stops reading after it unmounts', async () => {
    const view = render(<Probe />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    view.unmount();

    await act(() => vi.advanceTimersByTimeAsync(TASK_REFRESH_MS * 3));

    expect(read).toHaveBeenCalledOnce();
  });
});
