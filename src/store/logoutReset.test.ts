import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from '../../shared/schema';
import { useAuthStore } from './authStore';
import { useEventStore } from './eventStore';
import { useMapStore } from './mapStore';
import { useTaskStore } from './taskStore';

vi.mock('../services/event.service', () => ({ getEventById: vi.fn() }));

describe('logout starts the next team on this phone clean', () => {
  beforeEach(() => {
    useAuthStore.setState({ isAuthenticated: true, team: { id: 't', eventId: 'e' } as never, tenant: { id: 'x' } as never });
    useEventStore.setState({ event: { id: 'e', name: 'Old event' } as Event });
    useMapStore.setState({ center: [48, 11], zoom: 16, userLocation: { lat: 48, lng: 11 }, selectedMarkerId: 'a', isMapReady: true });
  });

  it('forgets the event', () => {
    useAuthStore.getState().logout();
    expect(useEventStore.getState().event).toBeNull();
  });

  it('forgets the map position, zoom, location and selection', () => {
    useAuthStore.getState().logout();
    expect(useMapStore.getState()).toMatchObject({
      center: null,
      zoom: useMapStore.getInitialState().zoom,
      userLocation: null,
      selectedMarkerId: null,
      isMapReady: false,
      centreSource: null,
    });
  });
});

// #171 item 1
describe('logout leaves no task list state for the next team', () => {
  it('resets the filter, sort and upload, and waits for the next read', () => {
    useTaskStore.setState({ filter: 'completed', sortBy: 'distance', uploadingTaskId: 'task-a', isLoading: false });
    useAuthStore.getState().logout();
    expect(useTaskStore.getState()).toMatchObject({
      filter: useTaskStore.getInitialState().filter,
      sortBy: useTaskStore.getInitialState().sortBy,
      uploadingTaskId: null,
      isLoading: true,
    });
  });
});
