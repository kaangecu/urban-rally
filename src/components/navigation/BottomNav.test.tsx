import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Task } from '../../../shared/schema';
import { TaskCard } from '../../features/tasks/TaskCard';
import { AppHeader } from './AppHeader';

describe('points in the header and on cards', () => {
  it('shows the header score with a thousands separator and a lowercase "pts"', () => {
    render(<AppHeader teamName="Night Owls" eventName="Campus Rally" score={1250} onLogout={() => {}} />);
    expect(screen.getByText('1,250')).toBeInTheDocument();
    expect(screen.getByText('pts')).not.toHaveClass('uppercase');
  });

  it('groups thousands on a task card', () => {
    const task = { id: 'a', title: 'Big one', description: '', type: 'PHOTO', points: 1250, isActive: true } as Task;
    render(<TaskCard task={task} isCompleted={false} />);
    expect(screen.getByText('+1,250 pts')).toBeInTheDocument();
  });
});
