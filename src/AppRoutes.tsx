import { useEffect, useLayoutEffect, useRef } from 'react';
import { Navigate, Route, Routes, useLocation, useMatch, useNavigate, useParams } from 'react-router';
import { LayoutDashboard } from 'lucide-react';
import { EmptyState } from './components/ui/EmptyState';
import { TeamCodeLogin } from './features/auth/TeamCodeLogin';
import { GameMap } from './features/map/GameMap';
import { TaskList } from './features/tasks/TaskList';
import { useAuthStore } from './store/authStore';
import { useTaskStore } from './store/taskStore';

/** /join/:code from a QR code: the join screen with the code filled in */
function JoinWithCode() {
  return <TeamCodeLogin initialCode={useParams().code} />;
}

/**
 * Keeps the open task and the URL in step: /tasks/:id opens that task (also
 * after a reload, once the tasks are loaded), and opening or closing a task
 * changes the URL, so the phone's back button closes it.
 */
function TaskUrlSync() {
  const id = useMatch('/tasks/:id')?.params.id;
  const tasks = useTaskStore((state) => state.tasks);
  const navigate = useNavigate();
  const location = useLocation();
  // Latest URL for the store subscription below
  const current = useRef({ id, location });
  useLayoutEffect(() => {
    current.current = { id, location };
  });

  // URL to store
  useEffect(() => {
    const { selectedTask, setSelectedTask } = useTaskStore.getState();
    if (id && selectedTask?.id !== id) {
      const task = tasks.find((candidate) => candidate.id === id);
      if (task) setSelectedTask(task);
    } else if (!id && selectedTask) {
      setSelectedTask(null);
    }
  }, [id, tasks]);

  // Store to URL
  useEffect(
    () =>
      useTaskStore.subscribe((state, previous) => {
        if (state.selectedTask === previous.selectedTask) return;
        const next = state.selectedTask?.id;
        if (next === current.current.id) return;
        if (next) {
          navigate(`/tasks/${next}`, { state: { openedInApp: true } });
        } else if ((current.current.location.state as { openedInApp?: boolean } | null)?.openedInApp) {
          navigate(-1);
        } else {
          navigate('/tasks', { replace: true });
        }
      }),
    [navigate],
  );

  return null;
}

export function AppRoutes() {
  const { isAuthenticated, team } = useAuthStore();

  if (!isAuthenticated || !team) {
    return (
      <Routes>
        <Route path="/join/:code" element={<JoinWithCode />} />
        <Route path="*" element={<TeamCodeLogin />} />
      </Routes>
    );
  }

  return (
    <>
      <TaskUrlSync />
      <Routes>
        <Route path="/tasks/:id?" element={<TaskList />} />
        <Route
          path="/map"
          element={
            <div className="h-[calc(100vh-200px)] -mx-4 -my-6">
              <GameMap />
            </div>
          }
        />
        <Route
          path="/organiser"
          element={<EmptyState Icon={LayoutDashboard} title="Organiser dashboard" text="Coming in a later release." />}
        />
        <Route path="*" element={<Navigate to="/tasks" replace />} />
      </Routes>
    </>
  );
}
