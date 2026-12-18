import { create } from 'zustand';
import type { Task } from '../../shared/schema';

/** What the map centre came from: the fallback (tasks or app default), the event area, or the player */
export type CentreSource = 'fallback' | 'event' | 'player';

export interface StartView {
  center: [number, number];
  zoom?: number;
  source: CentreSource;
}

interface MapState {
  // Map state
  center: [number, number] | null;
  /** Lets the map move once from the fallback to the event area, never after the player took over */
  centreSource: CentreSource | null;
  zoom: number;
  userLocation: { lat: number; lng: number } | null;
  isTrackingLocation: boolean;
  
  // Task markers
  selectedMarkerId: string | null;
  hoveredMarkerId: string | null;
  
  // Map controls
  isMapReady: boolean;
  mapError: string | null;

  // Actions
  setCenter: (lat: number, lng: number) => void;
  setZoom: (zoom: number) => void;
  setUserLocation: (location: { lat: number; lng: number } | null) => void;
  setTrackingLocation: (tracking: boolean) => void;
  setSelectedMarkerId: (id: string | null) => void;
  setHoveredMarkerId: (id: string | null) => void;
  setMapReady: (ready: boolean) => void;
  setMapError: (error: string | null) => void;
  focusOnTask: (task: Task) => void;
  focusOnUser: () => void;
  setStartView: (view: StartView) => void;
  /** Back to the initial state, for the next team on this phone */
  reset: () => void;
}

export const useMapStore = create<MapState>((set, get, store) => ({
  // Initial state
  center: null,
  centreSource: null,
  zoom: 13,
  userLocation: null,
  isTrackingLocation: false,
  selectedMarkerId: null,
  hoveredMarkerId: null,
  isMapReady: false,
  mapError: null,

  // Actions
  setCenter: (lat, lng) =>
    set({
      center: [lat, lng],
    }),

  setZoom: (zoom) =>
    set({
      zoom,
    }),

  setUserLocation: (userLocation) =>
    set({
      userLocation,
    }),

  setTrackingLocation: (isTrackingLocation) =>
    set({
      isTrackingLocation,
    }),

  setSelectedMarkerId: (selectedMarkerId) =>
    set({
      selectedMarkerId,
    }),

  setHoveredMarkerId: (hoveredMarkerId) =>
    set({
      hoveredMarkerId,
    }),

  setMapReady: (isMapReady) =>
    set({
      isMapReady,
    }),

  setMapError: (mapError) =>
    set({
      mapError,
    }),

  focusOnTask: (task) => {
    if (task.coordinates) {
      set({
        center: [task.coordinates.lat, task.coordinates.lng],
        centreSource: 'player',
        zoom: 16,
        selectedMarkerId: task.id,
      });
    }
  },

  focusOnUser: () => {
    const { userLocation } = get();
    if (userLocation) {
      set({
        center: [userLocation.lat, userLocation.lng],
        centreSource: 'player',
        zoom: 16,
      });
    }
  },

  setStartView: ({ center, zoom, source }) =>
    set(zoom === undefined ? { center, centreSource: source } : { center, zoom, centreSource: source }),

  reset: () => set(store.getInitialState()),
}));
