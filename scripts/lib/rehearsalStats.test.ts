import { describe, expect, it } from 'vitest';
import { estimateCost, summarise } from './rehearsalStats';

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
