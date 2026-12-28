import { useEffect } from 'react';
import { useAuthStore } from '../store/authStore';
import { useEventStore } from '../store/eventStore';
import { useTaskStore } from '../store/taskStore';
import { getTasksByEvent, UNLOCK_MARGIN_MS } from '../services/task.service';

/** How often the tasks are read again while the app is open, so a task shows about a minute after it unlocks */
export const TASK_REFRESH_MS = 60_000;
// Longest delay setTimeout takes; later start times are caught by the interval
const MAX_TIMEOUT_MS = 2_147_483_647;

/** Still the same team's event (no logout or move while a read was out) */
const stillCurrent = (eventId: string) => useAuthStore.getState().team?.eventId === eventId;

/**
 * Reads the team's event tasks: once per event (not on every team snapshot or
 * each time a screen opens again), then quietly again just after the event start and
 * every minute while the app is visible, so new and unlocked tasks show
 * up. Called in App, so a reload on /map has its markers without a visit to the
 * list first, and in the list, which also works on its own. A read already out
 * for the event is not started twice.
 */
export function useEventTasks() {
  const eventId = useAuthStore((state) => state.team?.eventId);
  const tenantId = useAuthStore((state) => state.team?.tenantId);
  const hasTenant = useAuthStore((state) => !!state.tenant);
  const startDate = useEventStore((state) => (state.event?.id === eventId ? state.event?.startDate : undefined));

  // First read, with the loading state
  useEffect(() => {
    if (!eventId || !tenantId || !hasTenant) return;
    const { tasksEventId, readingEventId, tasks, setLoading, setTasks, setError } = useTaskStore.getState();
    if (readingEventId === eventId || (tasksEventId === eventId && tasks.length > 0)) return;
    useTaskStore.setState({ readingEventId: eventId });

    const loadTasks = async () => {
      setLoading(true);
      try {
        const read = await getTasksByEvent(eventId, tenantId);
        if (stillCurrent(eventId)) setTasks(read, eventId);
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

  // Quiet refreshes: no skeleton, and the tasks on screen stay if a read fails
  useEffect(() => {
    if (!eventId || !tenantId || !hasTenant) return;
    const refresh = async () => {
      if (document.visibilityState === 'hidden') return;
      if (useTaskStore.getState().readingEventId === eventId) return;
      useTaskStore.setState({ readingEventId: eventId });
      try {
        const tasks = await getTasksByEvent(eventId, tenantId);
        if (stillCurrent(eventId)) useTaskStore.getState().setTasks(tasks, eventId);
      } catch (err) {
        console.warn('Task refresh failed, keeping the current tasks:', err);
      } finally {
        if (useTaskStore.getState().readingEventId === eventId) useTaskStore.setState({ readingEventId: null });
      }
    };

    const interval = setInterval(refresh, TASK_REFRESH_MS);
    // Just after the start, so the read's margin no longer leaves out the tasks that unlock at it
    const untilStart = startDate instanceof Date ? startDate.getTime() + UNLOCK_MARGIN_MS + 1_000 - Date.now() : 0;
    const atStart = untilStart > 0 && untilStart <= MAX_TIMEOUT_MS ? setTimeout(refresh, untilStart) : undefined;
    return () => {
      clearInterval(interval);
      clearTimeout(atStart);
    };
  }, [eventId, tenantId, hasTenant, startDate]);
}
