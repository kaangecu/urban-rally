import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '../shared/schema';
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

  it('sends a signed-out player to / so the next team does not land on the last team\'s task', () => {
    renderAt('/tasks/task-a');
    expect(screen.getByText('Join screen empty')).toBeInTheDocument();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/$/);
  });

  it('leaves an unknown task id for the list once the tasks are loaded, with a notice', () => {
    signIn();
    renderAt('/tasks/nope');

    act(() => useTaskStore.setState({ tasks: [task], tasksEventId: 'e', isLoading: false }));

    expect(screen.getByTestId('path')).toHaveTextContent(/^\/tasks$/);
    expect(useTaskStore.getState().selectedTask).toBeNull();
    expect(useTaskStore.getState().notice).toMatch(/isn't in this event/);
  });

  it('does not open a task from a link before it unlocks', () => {
    signIn();
    const locked = { ...task, unlockAt: new Date(Date.now() + 3_600_000) } as Task;
    renderAt('/tasks/task-a');

    act(() => useTaskStore.setState({ tasks: [locked], tasksEventId: 'e', isLoading: false }));

    expect(useTaskStore.getState().selectedTask).toBeNull();
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/tasks$/);
    expect(useTaskStore.getState().notice).toMatch(/isn't open/);
  });

  it('opens a task from the map without leaving the map, and back returns to the map', () => {
    signIn();
    useTaskStore.setState({ tasks: [task] });
    renderAt('/map');

    act(() => useTaskStore.getState().setSelectedTask(task));
    expect(screen.getByTestId('path')).toHaveTextContent('/map/tasks/task-a');
    expect(screen.getByText('Map')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Phone back' }));
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/map$/);
    expect(useTaskStore.getState().selectedTask).toBeNull();
  });

  it('opens the task on /map/tasks/:id over the map', () => {
    signIn();
    useTaskStore.setState({ tasks: [task] });
    renderAt('/map/tasks/task-a');
    expect(screen.getByText('Map')).toBeInTheDocument();
    expect(useTaskStore.getState().selectedTask?.id).toBe('task-a');
  });

  it("tells a signed-in player that another team's join link was not used", () => {
    signIn();
    renderAt('/join/OTHER234');
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/tasks$/);
    expect(useTaskStore.getState().notice).toMatch(/already in/);
  });

  it('opens its own join link quietly, as right after joining', () => {
    signIn();
    useAuthStore.setState({ team: { ...useAuthStore.getState().team!, accessCode: 'ABCD2345' } });
    renderAt('/join/abcd2345');
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/tasks$/);
    expect(useTaskStore.getState().notice).toBeNull();
  });
});
