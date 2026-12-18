import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from '../../../shared/schema';
import { getTasksByEvent } from '../../services/task.service';
import { useAuthStore } from '../../store/authStore';
import { useEventStore } from '../../store/eventStore';
import { useTaskStore } from '../../store/taskStore';
import { TaskList } from './TaskList';

vi.mock('../../services/task.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/task.service')>()),
  getTasksByEvent: vi.fn(),
}));

const loadTasks = vi.mocked(getTasksByEvent);
const startsAt = (startDate: Date) =>
  useEventStore.setState({ event: { id: 'e', name: 'Welcome Week', startDate, endDate: new Date(startDate.getTime() + 8 * 3600e3) } as Event });

describe('TaskList empty state and the event start', () => {
  beforeEach(() => {
    useAuthStore.setState({
      isAuthenticated: true,
      team: { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
      tenant: { id: 'x', name: 'Rally' } as never,
    });
    useTaskStore.setState(useTaskStore.getInitialState());
    useEventStore.setState(useEventStore.getInitialState());
    loadTasks.mockResolvedValue([]);
  });

  it('says when the event starts if it has not started yet', async () => {
    const start = new Date(Date.now() + 2 * 24 * 3600e3);
    start.setHours(10, 0, 0, 0);
    startsAt(start);

    render(<TaskList />);

    expect(await screen.findByRole('heading', { name: 'No tasks yet' })).toBeInTheDocument();
    const day = start.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    expect(screen.getByText(`Welcome Week starts ${day} at 10:00. Tasks open then.`)).toBeInTheDocument();
  });

  it('keeps the general text once the event has started', async () => {
    startsAt(new Date(Date.now() - 3600e3));
    render(<TaskList />);
    expect(await screen.findByText('Your organisers open tasks when the event starts. Check back then.')).toBeInTheDocument();
  });

  it('keeps the general text while the event is not loaded', async () => {
    render(<TaskList />);
    expect(await screen.findByText('Your organisers open tasks when the event starts. Check back then.')).toBeInTheDocument();
  });
});
