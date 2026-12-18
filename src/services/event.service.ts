import { doc, getDoc } from 'firebase/firestore';
import { getFirebaseFirestore } from './firebase.service';
import type { Event } from '../types/schema';

const toDate = (value: unknown) =>
  value && typeof (value as { toDate?: unknown }).toDate === 'function' ? (value as { toDate(): Date }).toDate() : (value as Date);

/** Reads events/{eventId}, which anyone may read (firestore.rules). */
export async function getEventById(eventId: string): Promise<Event | null> {
  const snapshot = await getDoc(doc(getFirebaseFirestore(), 'events', eventId));
  if (!snapshot.exists()) return null;
  const data = snapshot.data();
  return { ...data, id: snapshot.id, startDate: toDate(data.startDate), endDate: toDate(data.endDate) } as Event;
}
