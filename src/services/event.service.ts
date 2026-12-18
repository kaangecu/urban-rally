import { doc, getDoc } from 'firebase/firestore';
import { getFirebaseFirestore } from './firebase.service';
import type { Event } from '../../shared/schema';

/** A Firestore Timestamp, Date or date string as a Date; undefined when missing or unreadable */
function toDate(value: unknown): Date | undefined {
  if (value && typeof (value as { toDate?: unknown }).toDate === 'function') return (value as { toDate(): Date }).toDate();
  const date = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : undefined;
  return date && !Number.isNaN(date.getTime()) ? date : undefined;
}

/** Reads events/{eventId}, which anyone may read (firestore.rules). */
export async function getEventById(eventId: string): Promise<Event | null> {
  const snapshot = await getDoc(doc(getFirebaseFirestore(), 'events', eventId));
  if (!snapshot.exists()) return null;
  const data = snapshot.data();
  return { ...data, id: snapshot.id, startDate: toDate(data.startDate), endDate: toDate(data.endDate) } as Event;
}
