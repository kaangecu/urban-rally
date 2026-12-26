import { Timestamp } from 'firebase-admin/firestore';

const toDate = (value: unknown) => (value instanceof Timestamp ? value.toDate() : (value as Date | undefined));

interface EventWindow { isActive?: boolean; isPaused?: boolean; startDate?: unknown; endDate?: unknown }
interface TaskWindow { unlockAt?: unknown; expiresAt?: unknown }

/**
 * Why a submission can't be taken now, or null when it can. submitTask runs
 * this before its transaction as a fast path and again on the event read
 * inside it, so a pause or end that lands in between still refuses (F6).
 */
export function closedReason(event: EventWindow | undefined, task: TaskWindow, now: Date): 'paused' | 'closed' | null {
  if (event?.isPaused) return 'paused';
  const opens = [toDate(event?.startDate), toDate(task.unlockAt)];
  const closes = [toDate(event?.endDate), toDate(task.expiresAt)];
  if (!event?.isActive || opens.some((date) => date && now < date) || closes.some((date) => date && now > date)) return 'closed';
  return null;
}
