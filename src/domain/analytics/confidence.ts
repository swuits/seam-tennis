/**
 * How sure can we be of a percentage? Tennis samples are small (8 break points, 20 second
 * serves), so a raw percentage swings wildly by luck. Everything Seam *says* about a player goes
 * through these helpers first; the raw count is always shown next to it.
 */
import { Ratio } from '../stats';

/** 95% two-sided. */
export const Z95 = 1.96;
/** 90% two-sided: used for a coach's hint, which should be worth trying rather than proven. */
export const Z90 = 1.645;

export interface Interval {
  low: number;
  high: number;
}

/** Wilson score interval: behaves at 0%, 100% and tiny samples, where the textbook ± does not. */
export function wilson(r: Ratio, z: number = Z95): Interval | null {
  if (r.total <= 0) return null;
  const n = r.total;
  const p = r.made / n;
  const z2 = z * z;
  const mid = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return { low: Math.max(0, mid - half), high: Math.min(1, mid + half) };
}

/**
 * z-score of "a is a higher rate than b" (pooled two-proportion test). Null when either side is
 * empty or there is no variation to test.
 */
export function rateDifferenceZ(a: Ratio, b: Ratio): number | null {
  if (a.total === 0 || b.total === 0) return null;
  const pooled = (a.made + b.made) / (a.total + b.total);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / a.total + 1 / b.total));
  return se === 0 ? null : (a.made / a.total - b.made / b.total) / se;
}

export const sumRatios = (rs: readonly Ratio[]): Ratio =>
  rs.reduce<Ratio>((acc, r) => ({ made: acc.made + r.made, total: acc.total + r.total }), { made: 0, total: 0 });

export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
