import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from '../../shared/schema';
import { getEventById } from '../services/event.service';
import { useEventStore } from './eventStore';

vi.mock('../services/event.service', () => ({ getEventById: vi.fn() }));

const loadEvent = vi.mocked(getEventById);
const event = {
  id: 'e1',
  tenantId: 'x',
  name: 'Welcome Week',
  startDate: new Date('2026-12-06T10:00:00'),
  endDate: new Date('2026-12-06T18:00:00'),
  isActive: true,
  mapCenter: { lat: 48.137, lng: 11.575 },
  mapZoom: 15,
} as Event;

describe('eventStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useEventStore.setState(useEventStore.getInitialState());
  });

  it('starts empty', () => {
    expect(useEventStore.getState().event).toBeNull();
  });

  it('loads the event once and keeps it', async () => {
    loadEvent.mockResolvedValue(event);

    await useEventStore.getState().loadEvent('e1');
    await useEventStore.getState().loadEvent('e1');

    expect(useEventStore.getState().event).toEqual(event);
    expect(loadEvent).toHaveBeenCalledOnce();
  });

  it('loads again for another event', async () => {
    loadEvent.mockResolvedValueOnce(event).mockResolvedValueOnce({ ...event, id: 'e2', name: 'Other' });

    await useEventStore.getState().loadEvent('e1');
    await useEventStore.getState().loadEvent('e2');

    expect(useEventStore.getState().event?.name).toBe('Other');
  });

  it('keeps no event and allows a retry when the read fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loadEvent.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(event);

    await useEventStore.getState().loadEvent('e1');
    expect(useEventStore.getState().event).toBeNull();

    await useEventStore.getState().loadEvent('e1');
    expect(useEventStore.getState().event).toEqual(event);
  });
});
