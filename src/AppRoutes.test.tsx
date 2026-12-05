import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from './types/schema';
import { useAuthStore } from './store/authStore';
import { useTaskStore } from './store/taskStore';
import { AppRoutes } from './AppRoutes';

// The screens themselves have their own tests; here they only mark which one is shown
vi.mock('./features/auth/TeamCodeLogin', () => ({
  TeamCodeLogin: ({ initialCode }: { initialCode?: string }) => <p>Join screen {initialCode ?? 'empty'}</p>,
}));
vi.mock('./features/tasks/TaskList', () => ({ TaskList: () => <p>Task list</p> }));
vi.mock('./features/map/GameMap', () => ({ GameMap: () => <p>Map</p> }));

const task = { id: 'task-a', title: 'Task a', type: 'PHOTO', points: 20, isActive: true } as Task;
function Probe() {
  const navigate = useNavigate();
  return (
    <>
      <p data-testid="path">{useLocation().pathname}</p>
      <button type="button" onClick={() => navigate(-1)}>Phone back</button>
    </>
  );
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <Probe />
    </MemoryRouter>,
  );
}

const signIn = () =>
  useAuthStore.setState({
    isAuthenticated: true,
    team: { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
    tenant: { id: 'x', name: 'Rally' } as never,
  });

describe('AppRoutes', () => {
  beforeEach(() => {
    useAuthStore.setState({ isAuthenticated: false, team: null, tenant: null });
    useTaskStore.setState(useTaskStore.getInitialState());
  });

  it('opens the join screen with the code from a QR link filled in', () => {
    renderAt('/join/ABCD2345');
    expect(screen.getByText('Join screen ABCD2345')).toBeInTheDocument();
  });

  it('shows the join screen on any path while signed out', () => {
    renderAt('/tasks');
    expect(screen.getByText('Join screen empty')).toBeInTheDocument();
  });

  it('goes to the task list after joining from a join link', () => {
    signIn();
    renderAt('/join/ABCD2345');
    expect(screen.getByText('Task list')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent('/tasks');
  });

  it('shows the task list on /tasks', () => {
    signIn();
    renderAt('/tasks');
    expect(screen.getByText('Task list')).toBeInTheDocument();
  });

  it('opens the task on /tasks/:id once the tasks are loaded, so a reload keeps it', () => {
    signIn();
    renderAt('/tasks/task-a');
    expect(useTaskStore.getState().selectedTask).toBeNull();

    act(() => useTaskStore.setState({ tasks: [task] }));

    expect(useTaskStore.getState().selectedTask?.id).toBe('task-a');
  });

  it('puts an opened task in the URL and the back button closes it', () => {
    signIn();
    useTaskStore.setState({ tasks: [task] });
    renderAt('/tasks');

    act(() => useTaskStore.getState().setSelectedTask(task));
    expect(screen.getByTestId('path')).toHaveTextContent('/tasks/task-a');

    fireEvent.click(screen.getByRole('button', { name: 'Phone back' }));
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/tasks$/);
    expect(useTaskStore.getState().selectedTask).toBeNull();
  });

  it('closing the task goes back to the list', () => {
    signIn();
    useTaskStore.setState({ tasks: [task] });
    renderAt('/tasks');
    act(() => useTaskStore.getState().setSelectedTask(task));

    act(() => useTaskStore.getState().setSelectedTask(null));

    expect(screen.getByTestId('path')).toHaveTextContent(/^\/tasks$/);
  });

  it('shows the map on /map', () => {
    signIn();
    renderAt('/map');
    expect(screen.getByText('Map')).toBeInTheDocument();
  });

  it('has an organiser placeholder', () => {
    signIn();
    renderAt('/organiser');
    expect(screen.getByRole('heading', { name: 'Organiser dashboard' })).toBeInTheDocument();
  });

  it('sends an unknown path to /tasks', () => {
    signIn();
    renderAt('/nope');
    expect(screen.getByText('Task list')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/tasks$/);
  });
});
