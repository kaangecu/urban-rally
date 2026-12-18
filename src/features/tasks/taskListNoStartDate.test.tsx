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

describe('TaskList with an event that has no start date', () => {
  beforeEach(() => {
    useAuthStore.setState({
      isAuthenticated: true,
      team: { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
      tenant: { id: 'x', name: 'Rally' } as never,
    });
    useTaskStore.setState(useTaskStore.getInitialState());
    vi.mocked(getTasksByEvent).mockResolvedValue([]);
  });

  it('shows the general text instead of crashing', async () => {
    useEventStore.setState({ event: { id: 'e', name: 'Welcome Week' } as Event });
    render(<TaskList />);
    expect(await screen.findByText('Your organisers open tasks when the event starts. Check back then.')).toBeInTheDocument();
  });
});
