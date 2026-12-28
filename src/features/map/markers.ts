/**
 * What a task marker shows on the map: its state, its accessible name and where the map starts.
 */

import type { GeoLocation, Task } from '../../../shared/schema';
import { appConfig } from '../../config/app.config';
import type { CentreSource, StartView } from '../../store/mapStore';
import { calculateDistance } from '../../utils/geo.utils';
import { getTaskTypeInfo } from '../../utils/taskTypes';

export type MarkerState = 'open' | 'in-range' | 'done' | 'locked' | 'expired';

interface MarkerContext {
  completed: boolean;
  userLocation: GeoLocation | null;
  now?: Date;
  /** The event's end; every task not done is closed after it */
  eventEnd?: Date;
}

export function getMarkerState(task: Task, { completed, userLocation, now = new Date(), eventEnd }: MarkerContext): MarkerState {
  if (completed) return 'done';
  if (task.unlockAt && task.unlockAt > now) return 'locked';
  if ((task.expiresAt && task.expiresAt <= now) || (eventEnd && eventEnd <= now)) return 'expired';
  if (userLocation && task.coordinates) {
    // || like the task detail, so a radius of 0 also falls back to the default
    const radius = task.radius || appConfig.taskCompletionRadius;
    if (calculateDistance(userLocation, task.coordinates) <= radius) return 'in-range';
  }
  return 'open';
}

export function getMarkerLabel(task: Task, state: MarkerState): string {
  return `${task.title}, ${getTaskTypeInfo(task.type).label.toLowerCase()}, ${state.replace('-', ' ')}`;
}

/** The event area when set, else the middle of the tasks, else the app default. */
export function getInitialCenter(tasks: Task[], eventCenter?: GeoLocation): [number, number] {
  if (eventCenter) return [eventCenter.lat, eventCenter.lng];
  const points = tasks.flatMap((task) => (task.coordinates ? [task.coordinates] : []));
  if (points.length === 0) return [appConfig.defaultMapCenter.lat, appConfig.defaultMapCenter.lng];
  const sum = points.reduce((acc, p) => ({ lat: acc.lat + p.lat, lng: acc.lng + p.lng }), { lat: 0, lng: 0 });
  return [sum.lat / points.length, sum.lng / points.length];
}

/**
 * Where the map should (re)start, or null to leave it. It starts on the event
 * area, or on the fallback until the event has loaded, and moves from the
 * fallback to the event area once. After that, or once the map follows the
 * player, it stays put.
 */
export function getStartView(
  source: CentreSource | null,
  tasks: Task[],
  event: { mapCenter?: GeoLocation; mapZoom?: number } | null | undefined,
): StartView | null {
  if (source === 'event' || source === 'player') return null;
  const center = getInitialCenter(tasks, event?.mapCenter);
  if (!event?.mapCenter) return { center, source: 'fallback' };
  return event.mapZoom ? { center, zoom: event.mapZoom, source: 'event' } : { center, source: 'event' };
}
