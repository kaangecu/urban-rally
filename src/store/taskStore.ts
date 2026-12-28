import { create } from 'zustand';
import type { Task } from '../../shared/schema';

interface TaskState {
  // State
  tasks: Task[];
  /** The event the tasks belong to, so the list reads them once per event */
  tasksEventId: string | null;
  /** The event whose tasks are being read, so App and the list don't both start a read */
  readingEventId: string | null;
  selectedTask: Task | null;
  isLoading: boolean;
  error: string | null;
  filter: 'all' | 'available' | 'completed';
  sortBy: 'points' | 'distance' | 'difficulty';
  /** Short confirmation shown on the list, e.g. after a task is sent */
  notice: string | null;
  noticeTone: 'success' | 'danger';
  /** The task whose photo or video is being sent, which keeps running after the player leaves */
  uploadingTaskId: string | null;
  /** Quiz misses per task, kept here so closing and reopening a quiz doesn't reset its attempts */
  quizProgress: Record<string, { attempts: number; wrong: (string | number)[] }>;

  // Actions
  setTasks: (tasks: Task[], eventId?: string) => void;
  setSelectedTask: (task: Task | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setFilter: (filter: 'all' | 'available' | 'completed') => void;
  setSortBy: (sortBy: 'points' | 'distance' | 'difficulty') => void;
  setUploadingTaskId: (uploadingTaskId: string | null) => void;
  recordQuizMiss: (taskId: string, answer: string | number) => void;
  clearTasks: () => void;
  setNotice: (notice: string | null, tone?: 'success' | 'danger') => void;
}

export const useTaskStore = create<TaskState>((set) => ({
  // Initial state
  tasks: [],
  tasksEventId: null,
  readingEventId: null,
  selectedTask: null,
  // True until the first load finishes, so the list never flashes its empty state
  isLoading: true,
  error: null,
  filter: 'available',
  sortBy: 'points',
  notice: null,
  noticeTone: 'success',
  uploadingTaskId: null,
  quizProgress: {},

  // Actions
  setTasks: (tasks, eventId) =>
    set({
      tasks,
      tasksEventId: eventId ?? null,
      error: null,
    }),

  setSelectedTask: (selectedTask) =>
    set({
      selectedTask,
    }),

  // Starting a load clears the last error; finishing one must not wipe an error set by the load
  setLoading: (isLoading) => set(isLoading ? { isLoading, error: null } : { isLoading }),

  setError: (error) =>
    set({
      error,
      isLoading: false,
    }),

  setFilter: (filter) =>
    set({
      filter,
    }),

  setSortBy: (sortBy) =>
    set({
      sortBy,
    }),

  setNotice: (notice, noticeTone = 'success') => set({ notice, noticeTone }),
  setUploadingTaskId: (uploadingTaskId) => set({ uploadingTaskId }),

  recordQuizMiss: (taskId, answer) =>
    set((state) => {
      const current = state.quizProgress[taskId] ?? { attempts: 0, wrong: [] };
      return {
        quizProgress: {
          ...state.quizProgress,
          [taskId]: { attempts: current.attempts + 1, wrong: [...current.wrong, answer] },
        },
      };
    }),

  clearTasks: () =>
    set({
      tasks: [],
      tasksEventId: null,
      readingEventId: null,
      selectedTask: null,
      quizProgress: {},
      notice: null,
      error: null,
      // The next team starts like a fresh app: its own filter and sort, no
      // upload, and a skeleton (not "No tasks yet") until its tasks are read
      filter: 'available',
      sortBy: 'points',
      uploadingTaskId: null,
      isLoading: true,
    }),
}));
