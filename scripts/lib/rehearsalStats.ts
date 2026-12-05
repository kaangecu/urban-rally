/** Pure helpers for scripts/rehearsal.ts (I5). */

export interface Sample {
  name: string;
  ms: number;
  ok: boolean;
}

export interface CallStats {
  count: number;
  errors: number;
  p50: number;
  p95: number;
  max: number;
}

/** Nearest-rank percentile of sorted values. */
const percentile = (sorted: number[], p: number) => sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];

export function summarise(samples: Sample[]): Record<string, CallStats> {
  const byName = new Map<string, Sample[]>();
  for (const sample of samples) byName.set(sample.name, [...(byName.get(sample.name) ?? []), sample]);
  return Object.fromEntries(
    [...byName].map(([name, list]) => {
      const sorted = list.map((sample) => sample.ms).sort((a, b) => a - b);
      return [name, {
        count: list.length,
        errors: list.filter((sample) => !sample.ok).length,
        p50: percentile(sorted, 50),
        p95: percentile(sorted, 95),
        max: sorted[sorted.length - 1],
      }];
    }),
  );
}

export interface Usage {
  invocations: number;
  reads: number;
  writes: number;
  uploadedGb: number;
}

export interface Prices {
  perMillionInvocations: number;
  perHundredKReads: number;
  perHundredKWrites: number;
  perGbMonth: number;
}

/**
 * Rough list prices in USD (europe-west3, late 2026); check the pricing
 * pages and the billing report after a real run. Compute time is not
 * included: the billing report shows it.
 */
export const DEFAULT_PRICES: Prices = {
  perMillionInvocations: 0.4,
  perHundredKReads: 0.06,
  perHundredKWrites: 0.18,
  perGbMonth: 0.026,
};

export function estimateCost(usage: Usage, prices: Prices = DEFAULT_PRICES): number {
  return (
    (usage.invocations / 1_000_000) * prices.perMillionInvocations +
    (usage.reads / 100_000) * prices.perHundredKReads +
    (usage.writes / 100_000) * prices.perHundredKWrites +
    usage.uploadedGb * prices.perGbMonth
  );
}
