import { describe, expect, it } from 'vitest';
import type { Task } from '../../../shared/schema';
import { getMarkerLabel, getMarkerState } from './markers';

const NOW = new Date('2026-10-23T12:00:00Z');
const at = { lat: 52.5186, lng: 13.3762 };
// About 40 m north of the task: inside the detail's 50 m default, outside 30 m
const fortyMetres = { lat: 52.51896, lng: 13.3762 };

function task(overrides: Partial<Task> = {}): Task {
  return { id: 'r', title: 'Reichstag Building', type: 'PHOTO', points: 80, isActive: true, coordinates: at, ...overrides } as Task;
}

describe('getMarkerState and closed tasks', () => {
  it('is expired once the task has expired, even when the player is near', () => {
    const expiresAt = new Date('2026-10-23T11:00:00Z');
    expect(getMarkerState(task({ expiresAt }), { completed: false, userLocation: at, now: NOW })).toBe('expired');
  });

  it('is expired once the event has ended', () => {
    const eventEnd = new Date('2026-10-23T11:59:00Z');
    expect(getMarkerState(task(), { completed: false, userLocation: at, now: NOW, eventEnd })).toBe('expired');
  });

  it('stays done for a task the team completed before it expired', () => {
    const expiresAt = new Date('2026-10-23T11:00:00Z');
    expect(getMarkerState(task({ expiresAt }), { completed: true, userLocation: at, now: NOW })).toBe('done');
  });

  it('names the expired state', () => {
    expect(getMarkerLabel(task(), 'expired')).toBe('Reichstag Building, photo, expired');
  });
});

describe('getMarkerState default radius', () => {
  it('uses the same 50 m default as the task detail for a task with no radius', () => {
    expect(getMarkerState(task(), { completed: false, userLocation: fortyMetres, now: NOW })).toBe('in-range');
  });
});
