import { useEffect } from 'react';
import { getTasksByEvent } from '../../services/task.service';
import { useAuthStore } from '../../store/authStore';
import { useEventStore } from '../../store/eventStore';
import { useTaskStore } from '../../store/taskStore';

/** How often the tasks are read again while the app is open */
export const TASK_REFRESH_MS = 5 * 60_000;
// Longest delay setTimeout takes; later start times are caught by the interval
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Reads the team's tasks: once per event (not on every team snapshot or each
 * time a screen opens again), then quietly again at the event start and every
 * few minutes while the app is visible, so new and unlocked tasks show up.
 */
export function useEventTasks() {
  const eventId = useAuthStore((state) => state.team?.eventId);
  const tenantId = useAuthStore((state) => state.team?.tenantId);
  const hasTenant = useAuthStore((state) => !!state.tenant);
  const startDate = useEventStore((state) => (state.event?.id === eventId ? state.event?.startDate : undefined));

  // First read, with the loading state
  useEffect(() => {
    if (!eventId || !tenantId || !hasTenant) return;
    const { tasksEventId, tasks, setLoading, setTasks, setError } = useTaskStore.getState();
    if (tasksEventId === eventId && tasks.length > 0) return;

    const loadTasks = async () => {
      setLoading(true);
      try {
        setTasks(await getTasksByEvent(eventId, tenantId), eventId);
      } catch (err) {
        console.error('Failed to load tasks:', err);
        setError('Failed to load tasks. Please try again.');
      } finally {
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
      try {
        const tasks = await getTasksByEvent(eventId, tenantId);
        // Still the same team's event (no logout or move in the meantime)
        if (useAuthStore.getState().team?.eventId === eventId) useTaskStore.getState().setTasks(tasks, eventId);
      } catch (err) {
        console.warn('Task refresh failed, keeping the current tasks:', err);
      }
    };

    const interval = setInterval(refresh, TASK_REFRESH_MS);
    const untilStart = startDate instanceof Date ? startDate.getTime() - Date.now() : 0;
    const atStart = untilStart > 0 && untilStart <= MAX_TIMEOUT_MS ? setTimeout(refresh, untilStart) : undefined;
    return () => {
      clearInterval(interval);
      clearTimeout(atStart);
    };
  }, [eventId, tenantId, hasTenant, startDate]);
}
