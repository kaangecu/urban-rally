import { create } from 'zustand';
import { getEventById } from '../services/event.service';
import type { Event } from '../../shared/schema';

interface EventState {
  /** The team's event, read once per event id */
  event: Event | null;
  loadEvent: (eventId: string) => Promise<void>;
  /** Forget the event (logout); a read still in flight is then dropped */
  clear: () => void;
}

// The read in flight. Only the latest asked-for event may land in the store,
// so an older read that finishes last (team switch, logout) is dropped.
let pending: { eventId: string; read?: Promise<void> } | null = null;

export const useEventStore = create<EventState>((set, get) => ({
  event: null,
  loadEvent: (eventId) => {
    if (get().event?.id === eventId) return Promise.resolve();
    if (pending?.eventId === eventId && pending.read) return pending.read;

    const mine: { eventId: string; read?: Promise<void> } = { eventId };
    pending = mine;
    mine.read = (async () => {
      try {
        const event = await getEventById(eventId);
        if (pending === mine) set({ event });
      } catch (error) {
        // The list and map fall back to their defaults; the next call retries
        console.error('Could not load the event:', error);
      } finally {
        if (pending === mine) pending = null;
      }
    })();
    return mine.read;
  },
  clear: () => {
    pending = null;
    set({ event: null });
  },
}));
