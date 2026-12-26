import { describe, expect, it } from 'vitest';
import { estimateCost, missedTargets, summarise } from './rehearsalStats';

describe('summarise', () => {
  it('reports count, errors and p50/p95/max per call', () => {
    const samples = Array.from({ length: 100 }, (_, i) => ({ name: 'submitTask', ms: i + 1, ok: i % 10 !== 0 }));
    expect(summarise(samples).submitTask).toEqual({ count: 100, errors: 10, p50: 50, p95: 95, max: 100 });
  });

  it('keeps calls apart', () => {
    const report = summarise([
      { name: 'joinTeam', ms: 300, ok: true },
      { name: 'submitTask', ms: 120, ok: true },
    ]);
    expect(Object.keys(report).sort()).toEqual(['joinTeam', 'submitTask']);
    expect(report.joinTeam.p95).toBe(300);
  });
});

describe('estimateCost', () => {
  it('adds invocations, document operations and storage at the given prices', () => {
    const cost = estimateCost(
      { invocations: 1_000_000, reads: 100_000, writes: 100_000, uploadedGb: 1 },
      { perMillionInvocations: 0.4, perHundredKReads: 0.06, perHundredKWrites: 0.18, perGbMonth: 0.026 },
    );
    expect(cost).toBeCloseTo(0.4 + 0.06 + 0.18 + 0.026, 5);
  });
});

describe('missedTargets', () => {
  const stats = (p95: number, errors = 0) => ({ count: 10, errors, p50: p95 / 2, p95, max: p95 });

  it('passes a run under 1.5 s p95, with no errors and under $1', () => {
    expect(missedTargets({ submitTask: stats(1200), joinTeam: stats(400) }, 0.4)).toEqual([]);
  });

  it('names each missed target', () => {
    const missed = missedTargets({ submitTask: stats(1800), joinTeam: stats(400, 2) }, 1.3);
    expect(missed).toHaveLength(3);
    expect(missed[0]).toMatch(/p95 1800 ms/);
    expect(missed[1]).toMatch(/2 errors/);
    expect(missed[2]).toMatch(/1\.30/);
  });

  it('fails a run without any submitTask call', () => {
    expect(missedTargets({ joinTeam: stats(400) }, 0)).toEqual([expect.stringMatching(/submitTask p95 missing/)]);
  });
});
