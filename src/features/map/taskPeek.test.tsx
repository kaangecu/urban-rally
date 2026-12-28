import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Task } from '../../../shared/schema';
import { useTaskStore } from '../../store/taskStore';
import { TaskPeek } from './GameMapView';

const task = { id: 'r', title: 'Reichstag Building', type: 'PHOTO', points: 80, isActive: true } as Task;

describe('TaskPeek on the map', () => {
  beforeEach(() => useTaskStore.setState(useTaskStore.getInitialState()));

  it('opens an open task', async () => {
    render(<TaskPeek task={task} state="open" onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(useTaskStore.getState().selectedTask).toEqual(task);
  });

  it("says an expired task has closed and doesn't start it", async () => {
    render(<TaskPeek task={task} state="expired" onClose={() => {}} />);
    expect(screen.getByText('This task has closed.')).toBeInTheDocument();
    const open = screen.getByRole('button', { name: 'Open' });
    expect(open).toBeDisabled();
    await userEvent.click(open);
    expect(useTaskStore.getState().selectedTask).toBeNull();
  });
});
