import { create } from 'zustand';
import { getEventById } from '../services/event.service';
import type { Event } from '../types/schema';

interface EventState {
  /** The team's event, read once per event id */
  event: Event | null;
  loadEvent: (eventId: string) => Promise<void>;
}

export const useEventStore = create<EventState>((set, get) => ({
  event: null,
  loadEvent: async (eventId) => {
    if (get().event?.id === eventId) return;
    try {
      set({ event: await getEventById(eventId) });
    } catch (error) {
      // The list and map fall back to their defaults; the next call retries
      console.error('Could not load the event:', error);
    }
  },
}));
