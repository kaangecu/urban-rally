import { describe, expect, it } from 'vitest';
import { isFullRun, isOpen } from './rehearsalStats';

// Review of #131: judge cost only on a full run, and play only open tasks
describe('isFullRun', () => {
  it('is true only for at least 50 teams over at least 120 minutes', () => {
    expect(isFullRun(50, 120)).toBe(true);
    expect(isFullRun(60, 150)).toBe(true);
    expect(isFullRun(5, 120)).toBe(false);
    expect(isFullRun(50, 2)).toBe(false);
  });
});

describe('isOpen', () => {
  const now = new Date('2026-12-26T12:00:00Z');
  const event = { isActive: true, isPaused: false, startDate: new Date('2026-12-26T10:00:00Z'), endDate: new Date('2026-12-26T14:00:00Z') };

  it('takes a task inside the event and its own window', () => {
    expect(isOpen(event, { unlockAt: new Date('2026-12-26T11:00:00Z') }, now)).toBe(true);
  });

  it('skips an expired task, a paused event and an ended event', () => {
    expect(isOpen(event, { expiresAt: new Date('2026-12-26T11:59:00Z') }, now)).toBe(false);
    expect(isOpen({ ...event, isPaused: true }, {}, now)).toBe(false);
    expect(isOpen({ ...event, endDate: new Date('2026-12-26T11:00:00Z') }, {}, now)).toBe(false);
  });

  it('skips a task that unlocks later', () => {
    expect(isOpen(event, { unlockAt: new Date('2026-12-26T12:30:00Z') }, now)).toBe(false);
  });
});
