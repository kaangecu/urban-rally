import { create } from 'zustand';
import type { Event } from '../types/schema';

interface EventState {
  event: Event | null;
  loadEvent: (eventId: string) => Promise<void>;
}

export const useEventStore = create<EventState>(() => ({
  event: null,
  loadEvent: async () => {
    throw new Error('not implemented');
  },
}));
