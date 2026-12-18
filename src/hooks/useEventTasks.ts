import { useEffect } from 'react';
import { useAuthStore } from '../store/authStore';
import { useTaskStore } from '../store/taskStore';
import { getTasksByEvent } from '../services/task.service';

/**
 * Reads the team's event tasks once per event, for every screen. Called in App,
 * so a reload on /map has its markers without a visit to the list first, and
 * in the list, which also works on its own.
 */
export function useEventTasks() {
  const eventId = useAuthStore((state) => state.team?.eventId);
  const tenantId = useAuthStore((state) => state.team?.tenantId);
  const hasTenant = useAuthStore((state) => !!state.tenant);

  useEffect(() => {
    if (!eventId || !tenantId || !hasTenant) return;
    const { tasksEventId, readingEventId, tasks, setLoading, setTasks, setError } = useTaskStore.getState();
    if (readingEventId === eventId || (tasksEventId === eventId && tasks.length > 0)) return;
    useTaskStore.setState({ readingEventId: eventId });

    const loadTasks = async () => {
      setLoading(true);
      try {
        setTasks(await getTasksByEvent(eventId, tenantId), eventId);
      } catch (err) {
        console.error('Failed to load tasks:', err);
        setError('Failed to load tasks. Please try again.');
      } finally {
        if (useTaskStore.getState().readingEventId === eventId) useTaskStore.setState({ readingEventId: null });
        setLoading(false);
      }
    };
    void loadTasks();
  }, [eventId, tenantId, hasTenant]);
}
