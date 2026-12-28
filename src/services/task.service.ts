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
import { getFirebaseFirestore } from './firebase.service';
import type { GeoLocation, Task, Team } from '../../shared/schema';
import { taskConverter } from '../../shared/converters';
import { calculateDistance } from '../utils/geo.utils';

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
    // so the query has to say so. The margin covers a phone clock that runs a
    // little fast; a much faster clock gets one retry with a wider margin.
    const unlockedBy = (marginMs: number) => query(
      tasksRef,
      where('tenantId', '==', tenantId),
      where('eventId', '==', eventId),
      where('isActive', '==', true),
      where('unlockAt', '<=', Timestamp.fromMillis(Date.now() - marginMs))
    );

    const snapshot = await getDocs(unlockedBy(60_000)).catch((error: FirestoreError) => {
      if (error.code !== 'permission-denied') throw error;
      return getDocs(unlockedBy(15 * 60_000));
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

/** What a completed task earned the team (less than its points after a forgiven quiz typo) */
export function pointsEarned(team: Pick<Team, 'taskPoints'>, task: Task): number {
  return team.taskPoints?.[task.id] ?? task.points;
}

/**
 * Calculate task statistics
 */
export function getTaskStats(tasks: Task[], completedTaskIds: string[], taskPoints?: Team['taskPoints']) {
  const available = getAvailableTasks(tasks);
  const incomplete = getIncompleteTasks(available, completedTaskIds);
  const completed = getCompletedTasks(tasks, completedTaskIds);
  
  const totalPoints = tasks.reduce((sum, task) => sum + task.points, 0);
  const earnedPoints = completed.reduce((sum, task) => sum + pointsEarned({ taskPoints }, task), 0);
  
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
