import { 
  collection, 
  query, 
  where, 
  getDocs,
  doc,
  getDoc,
  Timestamp,
  type FirestoreError
} from 'firebase/firestore';
import { getIdTokenResult } from 'firebase/auth';
import { getFirebaseAuth, getFirebaseFirestore } from './firebase.service';
import type { GeoLocation, Task } from '../../shared/schema';
import { taskConverter } from '../../shared/converters';
import { calculateDistance } from '../utils/geo.utils';

/** How far before "now" a task read asks for, so a slightly fast phone clock passes the rule */
export const UNLOCK_MARGIN_MS = 5_000;

// How far the phone clock runs ahead of the server's, once measured
let phoneAheadMs = 0;

async function measurePhoneClock(): Promise<void> {
  const user = getFirebaseAuth().currentUser;
  if (!user) return;
  const { issuedAtTime } = await getIdTokenResult(user, true);
  phoneAheadMs = Math.max(0, Date.now() - new Date(issuedAtTime).getTime());
}

/**
 * Get all tasks for a specific event
 * Enforces multi-tenant isolation via tenantId
 */
export async function getTasksByEvent(
  eventId: string,
  tenantId: string
): Promise<Task[]> {
  try {
    const db = getFirebaseFirestore();
    const tasksRef = collection(db, 'tasks');
    
    // The rules only allow tasks of the player's event that have unlocked,
    // so the query has to say so, by the server's clock. A phone clock that
    // runs fast is refused once; the server time from a fresh ID token then
    // tells how far ahead it is, for this read and the next ones.
    const unlockedBy = () => query(
      tasksRef,
      where('tenantId', '==', tenantId),
      where('eventId', '==', eventId),
      where('isActive', '==', true),
      where('unlockAt', '<=', Timestamp.fromMillis(Date.now() - phoneAheadMs - UNLOCK_MARGIN_MS))
    );

    const snapshot = await getDocs(unlockedBy()).catch(async (error: FirestoreError) => {
      if (error.code !== 'permission-denied') throw error;
      await measurePhoneClock();
      return getDocs(unlockedBy());
    });
    
    const tasks: Task[] = snapshot.docs.map((doc) => taskConverter.fromFirestore(doc.id, doc.data()));
    
    // Sort by order field if it exists, otherwise by points
    tasks.sort((a, b) => {
      if (a.order !== undefined && b.order !== undefined) {
        return a.order - b.order;
      }
      return b.points - a.points;
    });
    
    return tasks;
  } catch (error) {
    console.error('Error fetching tasks:', error);
    throw new Error('Failed to fetch tasks');
  }
}

/**
 * Get a single task by ID
 */
export async function getTaskById(taskId: string): Promise<Task | null> {
  try {
    const db = getFirebaseFirestore();
    const taskRef = doc(db, 'tasks', taskId);
    const taskDoc = await getDoc(taskRef);
    
    if (!taskDoc.exists()) {
      return null;
    }
    
    return taskConverter.fromFirestore(taskDoc.id, taskDoc.data());
  } catch (error) {
    console.error('Error fetching task by ID:', error);
    throw new Error('Failed to fetch task');
  }
}

/**
 * Filter tasks that are currently available (unlocked and not expired)
 */
export function getAvailableTasks(tasks: Task[]): Task[] {
  const now = new Date();
  
  return tasks.filter(task => {
    // Check if task is unlocked
    const isUnlocked = !task.unlockAt || task.unlockAt <= now;
    
    // Check if task is not expired
    const isNotExpired = !task.expiresAt || task.expiresAt > now;
    
    return task.isActive && isUnlocked && isNotExpired;
  });
}

/**
 * Filter tasks by type
 */
export function getTasksByType(tasks: Task[], type: Task['type']): Task[] {
  return tasks.filter(task => task.type === type);
}

/**
 * Get tasks that haven't been completed by the team
 */
export function getIncompleteTasks(
  tasks: Task[],
  completedTaskIds: string[]
): Task[] {
  return tasks.filter(task => !completedTaskIds.includes(task.id));
}

/**
 * Get completed tasks
 */
export function getCompletedTasks(
  tasks: Task[],
  completedTaskIds: string[]
): Task[] {
  return tasks.filter(task => completedTaskIds.includes(task.id));
}

/**
 * Sort tasks by different criteria
 */
export function sortTasks(
  tasks: Task[],
  sortBy: 'points' | 'distance' | 'difficulty',
  userLocation?: GeoLocation | null
): Task[] {
  const sorted = [...tasks];
  
  switch (sortBy) {
    case 'points':
      return sorted.sort((a, b) => b.points - a.points);
    
    case 'difficulty': {
      const difficultyOrder: Record<string, number> = { easy: 1, medium: 2, hard: 3 };
      return sorted.sort((a, b) => {
        const aDiff = difficultyOrder[a.difficulty || 'medium'];
        const bDiff = difficultyOrder[b.difficulty || 'medium'];
        return aDiff - bDiff;
      });
    }
    
    case 'distance': {
      if (!userLocation) return sorted;
      // Tasks without a location go last
      const distance = (task: Task) =>
        task.coordinates ? calculateDistance(userLocation, task.coordinates) : Infinity;
      return sorted.sort((a, b) => distance(a) - distance(b));
    }
    
    default:
      return sorted;
  }
}

/**
 * Calculate task statistics
 */
export function getTaskStats(tasks: Task[], completedTaskIds: string[]) {
  const available = getAvailableTasks(tasks);
  const incomplete = getIncompleteTasks(available, completedTaskIds);
  const completed = getCompletedTasks(tasks, completedTaskIds);
  
  const totalPoints = tasks.reduce((sum, task) => sum + task.points, 0);
  const earnedPoints = completed.reduce((sum, task) => sum + task.points, 0);
  
  return {
    total: tasks.length,
    available: available.length,
    incomplete: incomplete.length,
    completed: completed.length,
    totalPoints,
    earnedPoints,
    completionRate: tasks.length > 0 
      ? Math.round((completed.length / tasks.length) * 100)
      : 0,
  };
}
