import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../../../shared/schema';
import { useAuthStore } from '../../store/authStore';
import { useTaskStore } from '../../store/taskStore';
import { TaskDetail } from './TaskDetail';

// #171 item 1: an upload of team A that lands after logout must not reach team B.
// Same TaskSubmission stand-in as taskDone.test.tsx: it keeps the first capture's callbacks.
type SubmissionProps = { onSent: (points: number | null) => void; onSendFailed: () => void; onCancel: () => void };
const firstCapture: { props: SubmissionProps | null } = { props: null };
vi.mock('../submissions/TaskSubmission', () => ({
  TaskSubmission: (props: SubmissionProps) => {
    firstCapture.props ??= props;
    return <button type="button" onClick={props.onCancel}>Keep playing</button>;
  },
}));
vi.mock('../../services/event.service', () => ({ getEventById: vi.fn() }));

const task = { id: 'gate', title: 'Gate', description: '', type: 'PHOTO', points: 150, isActive: true } as Task;
const teamB = { id: 'team-b', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never;

beforeEach(() => {
  useAuthStore.setState({
    isAuthenticated: true,
    team: { id: 'team-a', eventId: 'e', tenantId: 'x', score: 100, completedTaskIds: [] } as never,
    tenant: { id: 'x', name: 'Rally' } as never,
  });
  useTaskStore.setState({ selectedTask: task, notice: null });
  firstCapture.props = null;
});

async function startUploadThenSwitchTeam() {
  render(<TaskDetail />);
  await userEvent.click(screen.getByRole('button', { name: 'Take photo' }));
  act(() => {
    useAuthStore.getState().logout();
    useAuthStore.getState().setTeam(teamB);
  });
}

describe('an upload that lands after logout', () => {
  it('does not score or confirm for the next team', async () => {
    await startUploadThenSwitchTeam();
    act(() => firstCapture.props!.onSent(150));

    expect(useAuthStore.getState().team).toMatchObject({ id: 'team-b', score: 0, completedTaskIds: [] });
    expect(useTaskStore.getState().notice).toBeNull();
  });

  it("does not show the last team's failure to the next team", async () => {
    await startUploadThenSwitchTeam();
    act(() => firstCapture.props!.onSendFailed());

    expect(useTaskStore.getState().notice).toBeNull();
  });
});
