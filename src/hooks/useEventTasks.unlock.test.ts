import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from '../../shared/schema';
import { useAuthStore } from '../store/authStore';
import { useEventStore } from '../store/eventStore';
import { useTaskStore } from '../store/taskStore';
import { useEventTasks } from './useEventTasks';

// A fake Firestore that applies the tasks rule (`unlockAt <= request.time`) to
// the real query that getTasksByEvent builds. The server clock can differ from
// the phone clock (Date.now) by `phoneAheadMs`.
let phoneAheadMs = 0;
const serverNow = () => Date.now() - phoneAheadMs;
let serverTasks: Array<{ id: string; unlockAt: number }> = [];

vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  query: (_ref: unknown, ...wheres: Array<{ field: string; value: unknown }>) => wheres,
  where: (field: string, _op: string, value: unknown) => ({ field, value }),
  getDocs: async (wheres: Array<{ field: string; value: { ms: number } }>) => {
    const bound = wheres.find((w) => w.field === 'unlockAt')!.value.ms;
    if (bound > serverNow()) throw Object.assign(new Error('denied'), { code: 'permission-denied' });
    const docs = serverTasks
      .filter((task) => task.unlockAt <= bound)
      .map((task) => ({ id: task.id, data: () => ({ title: task.id, points: 10, isActive: true, unlockAt: new Date(task.unlockAt) }) }));
    return { docs };
  },
  doc: () => ({}),
  getDoc: async () => ({}),
  Timestamp: { fromMillis: (ms: number) => ({ ms }) },
}));
// A fresh ID token carries the server's time, rounded down to the second
vi.mock('firebase/auth', () => ({
  getIdTokenResult: async () => ({ issuedAtTime: new Date(Math.floor(serverNow() / 1000) * 1000).toUTCString() }),
}));
vi.mock('../services/firebase.service', () => ({
  getFirebaseFirestore: () => ({}),
  getFirebaseAuth: () => ({ currentUser: { uid: 'u' } }),
}));

const taskIds = () => useTaskStore.getState().tasks.map((task) => task.id);
const minutes = (n: number) => n * 60_000;

describe('useEventTasks and tasks that unlock while the app is open', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-28T10:00:00Z') });
    phoneAheadMs = 0;
    serverTasks = [];
    useTaskStore.setState(useTaskStore.getInitialState());
    useEventStore.setState(useEventStore.getInitialState());
    useAuthStore.setState({
      isAuthenticated: true,
      team: { id: 't', eventId: 'e', tenantId: 'x', score: 0, completedTaskIds: [] } as never,
      tenant: { id: 'x', name: 'Rally' } as never,
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows the tasks that unlock at the event start within about a minute of the start', async () => {
    const start = Date.now() + minutes(10);
    serverTasks = [{ id: 'at-start', unlockAt: start }];
    useEventStore.setState({ event: { id: 'e', name: 'Rally', startDate: new Date(start), endDate: new Date(start + minutes(240)) } as Event });

    renderHook(() => useEventTasks());
    await vi.advanceTimersByTimeAsync(0);
    expect(taskIds()).toEqual([]);

    await vi.advanceTimersByTimeAsync(minutes(10) + 70_000);
    expect(taskIds()).toEqual(['at-start']);
  });

  it('shows a task that unlocks mid-event within about a minute of its unlock time', async () => {
    serverTasks = [
      { id: 'open', unlockAt: Date.now() - minutes(30) },
      { id: 'later', unlockAt: Date.now() + minutes(20) },
    ];

    renderHook(() => useEventTasks());
    await vi.advanceTimersByTimeAsync(0);
    expect(taskIds()).toEqual(['open']);

    await vi.advanceTimersByTimeAsync(minutes(20) + 75_000);
    expect(taskIds()).toEqual(expect.arrayContaining(['open', 'later']));
  });

  it('loads the tasks on a phone whose clock is 20 minutes fast', async () => {
    phoneAheadMs = minutes(20);
    serverTasks = [{ id: 'open', unlockAt: serverNow() - minutes(5) }];

    renderHook(() => useEventTasks());
    await vi.advanceTimersByTimeAsync(0);

    expect(useTaskStore.getState().error).toBeNull();
    expect(taskIds()).toEqual(['open']);
  });
});
