import type { Event } from '../types/schema';

export async function getEventById(_eventId: string): Promise<Event | null> {
  throw new Error('not implemented');
}
