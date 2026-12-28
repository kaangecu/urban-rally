import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useMatch, useNavigate, useParams } from 'react-router';
import { LayoutDashboard } from 'lucide-react';
import { EmptyState } from './components/ui/EmptyState';
import { TeamCodeLogin } from './features/auth/TeamCodeLogin';
import { GameMap } from './features/map/GameMap';
import { TaskList } from './features/tasks/TaskList';
import { getAvailableTasks } from './services/task.service';
import { useAuthStore } from './store/authStore';
import { useTaskStore } from './store/taskStore';

/** /join/:code from a QR code: the join screen with the code filled in */
function JoinWithCode() {
  // A join made on this screen, maybe after correcting the link's code
  useEffect(
    () =>
      useAuthStore.subscribe((state) => {
        if (state.team) joinedOnLinkScreen = true;
      }),
    [],
  );
  return <TeamCodeLogin initialCode={useParams().code} />;
}

// Set by JoinWithCode, read once by AlreadyJoined: the URL still holds the
// link's code, which isn't "another team's link" for a team that just joined
let joinedOnLinkScreen = false;

/**
 * /join/:code while signed in: right after joining (or the team's own QR) it
 * goes quietly to the list; another team's code says why it wasn't used.
 */
function AlreadyJoined() {
  const code = useParams().code ?? '';
  const team = useAuthStore((state) => state.team);
  const navigate = useNavigate();
  const [justJoined] = useState(() => joinedOnLinkScreen);
  useEffect(() => {
    joinedOnLinkScreen = false;
    if (team && !justJoined && code.toUpperCase() !== team.accessCode?.toUpperCase()) {
      useTaskStore
        .getState()
        .setNotice(`You're already in ${team.teamName || team.accessCode || 'a team'}. Log out to join another team.`, 'danger');
    }
    navigate('/tasks', { replace: true });
  }, [code, team, navigate, justJoined]);
  return null;
}

/** The screen under an open task: the map for /map/tasks/:id, else the list */
const screenOf = (pathname: string) => (pathname.startsWith('/map') ? '/map' : '/tasks');

/**
 * Keeps the open task and the URL in step: /tasks/:id and /map/tasks/:id open
 * that task (also after a reload, once the tasks are loaded), and opening or
 * closing a task changes the URL, so the phone's back button closes it. The
 * screen underneath stays as it was.
 */
function TaskUrlSync() {
  const listMatch = useMatch('/tasks/:id');
  const mapMatch = useMatch('/map/tasks/:id');
  const id = (listMatch ?? mapMatch)?.params.id;
  const tasks = useTaskStore((state) => state.tasks);
  const loaded = useTaskStore((state) => !state.isLoading && state.tasksEventId !== null);
  const completedTaskIds = useAuthStore((state) => state.team?.completedTaskIds);
  const navigate = useNavigate();
  const location = useLocation();
  // Latest URL for the store subscription below
  const current = useRef({ id, location });
  useLayoutEffect(() => {
    current.current = { id, location };
  });

  // URL to store
  useEffect(() => {
    const { selectedTask, setSelectedTask, setNotice } = useTaskStore.getState();
    if (id && selectedTask?.id !== id) {
      const task = tasks.find((candidate) => candidate.id === id);
      const open = task && (completedTaskIds?.includes(task.id) || getAvailableTasks([task]).length > 0);
      if (open) {
        setSelectedTask(task);
      } else if (loaded) {
        // A link to a task from another event, a deleted one, or one that is locked or over
        setNotice(task ? "That task isn't open right now." : "That task isn't in this event.", 'danger');
        navigate(screenOf(location.pathname), { replace: true });
      }
    } else if (!id && selectedTask) {
      setSelectedTask(null);
    }
  }, [id, tasks, loaded, completedTaskIds, navigate, location.pathname]);

  // Store to URL
  useEffect(
    () =>
      useTaskStore.subscribe((state, previous) => {
        if (state.selectedTask === previous.selectedTask) return;
        const next = state.selectedTask?.id;
        if (next === current.current.id) return;
        const screen = screenOf(current.current.location.pathname);
        if (next) {
          navigate(`${screen === '/map' ? '/map' : ''}/tasks/${next}`, { state: { openedInApp: true } });
        } else if ((current.current.location.state as { openedInApp?: boolean } | null)?.openedInApp) {
          navigate(-1);
        } else {
          navigate(screen, { replace: true });
        }
      }),
    [navigate],
  );

  return null;
}

export function AppRoutes() {
  const signedIn = useAuthStore((state) => state.isAuthenticated && !!state.team);

  if (!signedIn) {
    return (
      <Routes>
        <Route path="/join/:code" element={<JoinWithCode />} />
        <Route path="/" element={<TeamCodeLogin />} />
        {/* After logout the next team starts at /, not on the last team's task or map */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }

  return (
    <>
      <TaskUrlSync />
      <Routes>
        <Route path="/join/:code" element={<AlreadyJoined />} />
        <Route path="/tasks/:id?" element={<TaskList />} />
        {/* /map/tasks/:id keeps the map mounted under the open task */}
        <Route
          path="/map"
          element={
            <div className="h-[calc(100vh-200px)] -mx-4 -my-6">
              <GameMap />
            </div>
          }
        >
          <Route path="tasks/:id" element={null} />
        </Route>
        <Route
          path="/organiser"
          element={<EmptyState Icon={LayoutDashboard} title="Organiser dashboard" text="Coming in a later release." />}
        />
        <Route path="*" element={<Navigate to="/tasks" replace />} />
      </Routes>
    </>
  );
}
