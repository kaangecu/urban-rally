import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDoc } from 'firebase/firestore';
import { getEventById } from './event.service';

vi.mock('./firebase.service', () => ({ getFirebaseFirestore: () => ({}) }));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), getDoc: vi.fn() }));

const snapshot = (data: Record<string, unknown>) =>
  ({ exists: () => true, id: 'e1', data: () => data }) as never;

describe('getEventById dates', () => {
  beforeEach(() => vi.mocked(getDoc).mockReset());

  it('turns Firestore Timestamps into Dates', async () => {
    const start = new Date('2026-12-06T10:00:00Z');
    vi.mocked(getDoc).mockResolvedValue(snapshot({ name: 'A', startDate: { toDate: () => start }, endDate: { toDate: () => start } }));
    expect((await getEventById('e1'))?.startDate).toEqual(start);
  });

  it('reads an ISO date string as a Date', async () => {
    vi.mocked(getDoc).mockResolvedValue(snapshot({ name: 'A', startDate: '2026-12-06T10:00:00Z' }));
    expect((await getEventById('e1'))?.startDate).toEqual(new Date('2026-12-06T10:00:00Z'));
  });

  it('leaves a missing or unreadable date out instead of passing it through', async () => {
    vi.mocked(getDoc).mockResolvedValue(snapshot({ name: 'A', startDate: 'not a date' }));
    const event = await getEventById('e1');
    expect(event?.startDate).toBeUndefined();
    expect(event?.endDate).toBeUndefined();
  });
});
