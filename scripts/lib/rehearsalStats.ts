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

/**
 * Targets for a full rehearsal: 50 teams for 120 minutes (decided
 * 2026-12-12, blocking question 13). The cost target only means something
 * for a run of that size.
 */
export const TARGETS = {
  submitTaskP95Ms: 1500,
  errors: 0,
  costUsd: 1,
};

/** One line per missed target; empty when the run meets them all. */
export function missedTargets(report: Record<string, CallStats>, costUsd: number, targets = TARGETS): string[] {
  const missed: string[] = [];
  const p95 = report.submitTask?.p95;
  if (p95 === undefined || p95 > targets.submitTaskP95Ms) {
    missed.push(`submitTask p95 ${p95 ?? 'missing'} ms (target under ${targets.submitTaskP95Ms} ms)`);
  }
  const errors = Object.values(report).reduce((sum, stats) => sum + stats.errors, 0);
  if (errors > targets.errors) missed.push(`${errors} errors (target ${targets.errors})`);
  if (costUsd > targets.costUsd) missed.push(`cost $${costUsd.toFixed(2)} (target under $${targets.costUsd})`);
  return missed;
}

/** Whether a run is big enough for the cost target to mean anything. */
export function isFullRun(teamCount: number, minutes: number): boolean {
  return teamCount >= 50 && minutes >= 120;
}

type When = Date | { toDate(): Date } | undefined;
const asDate = (value: When) => (value && 'toDate' in value ? value.toDate() : value);

/**
 * Whether submitTask would take this task now: the same rule as
 * closedReason in functions/src/eventWindow.ts, so a rehearsal doesn't count
 * the event's own schedule as errors.
 */
export function isOpen(
  event: { isActive?: boolean; isPaused?: boolean; startDate?: When; endDate?: When } | undefined,
  task: { unlockAt?: When; expiresAt?: When },
  now: Date,
): boolean {
  if (!event?.isActive || event.isPaused) return false;
  const opens = [asDate(event.startDate), asDate(task.unlockAt)];
  const closes = [asDate(event.endDate), asDate(task.expiresAt)];
  return !opens.some((date) => date && now < date) && !closes.some((date) => date && now > date);
}
