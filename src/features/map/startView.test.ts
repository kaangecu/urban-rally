import { describe, expect, it } from 'vitest';
import type { Task } from '../../../shared/schema';
import { getStartView } from './markers';
import { useMapStore } from '../../store/mapStore';

const tasks = [{ id: 'a', coordinates: { lat: 50, lng: 10 } }] as Task[];
const event = { mapCenter: { lat: 48.137, lng: 11.575 }, mapZoom: 15 };

describe('getStartView: where the map starts, and when it moves again', () => {
  it('starts on the event area with its zoom', () => {
    expect(getStartView(null, tasks, event)).toEqual({ center: [48.137, 11.575], zoom: 15, source: 'event' });
  });

  it('starts on the tasks while the event is not loaded yet', () => {
    expect(getStartView(null, tasks, null)).toEqual({ center: [50, 10], source: 'fallback' });
  });

  it('moves to the event area once the event arrives after a fallback start', () => {
    expect(getStartView('fallback', tasks, event)).toEqual({ center: [48.137, 11.575], zoom: 15, source: 'event' });
  });

  it('stays put once on the event area', () => {
    expect(getStartView('event', tasks, event)).toBeNull();
  });

  it('stays put once the map follows the player', () => {
    expect(getStartView('player', tasks, event)).toBeNull();
  });
});

describe('mapStore centre source', () => {
  it('marks the centre as the player once the map focuses on them', () => {
    useMapStore.setState(useMapStore.getInitialState());
    useMapStore.getState().setStartView({ center: [50, 10], source: 'fallback' });
    useMapStore.getState().setUserLocation({ lat: 1, lng: 2 });
    useMapStore.getState().focusOnUser();
    expect(useMapStore.getState().centreSource).toBe('player');
  });

  it('sets the centre, zoom and source of a start view', () => {
    useMapStore.setState(useMapStore.getInitialState());
    useMapStore.getState().setStartView({ center: [48, 11], zoom: 15, source: 'event' });
    expect(useMapStore.getState()).toMatchObject({ center: [48, 11], zoom: 15, centreSource: 'event' });
  });
});
