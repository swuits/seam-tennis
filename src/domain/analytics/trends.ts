/**
 * Is a number really moving? Compares your latest matches with the ones before.
 *
 * Results swing from match to match for reasons that have nothing to do with improvement (the
 * opponent, the wind). So the comparison first measures how much *you* normally vary between
 * matches and only calls a change real when it stands out from that.
 */
import { pct, Ratio } from '../stats';
import { sumRatios, Z95 } from './confidence';
import { allCourts, Evidence, isReliable } from './evidence';
import { MetricId } from './glossary';

export interface TrendMetric {
  id: MetricId;
  label: string;
  /** False when a lower number is better. */
  higherIsBetter: boolean;
  of: (e: Evidence) => Ratio;
}

export const TREND_METRICS: TrendMetric[] = [
  { id: 'firstServeIn', label: 'First serves in', higherIsBetter: true, of: (e) => allCourts(e.me.firstIn) },
  { id: 'servePointsWon', label: 'Points won serving', higherIsBetter: true, of: (e) => allCourts(e.me.serveWon) },
  { id: 'secondServeWon', label: 'Points won on second serve', higherIsBetter: true, of: (e) => e.me.secondWon },
  { id: 'returnPointsWon', label: 'Points won returning', higherIsBetter: true, of: (e) => e.me.returnWon },
  { id: 'breakPoints', label: 'Break points won', higherIsBetter: true, of: (e) => e.me.breakWon },
  { id: 'unforcedErrors', label: 'Lost points that were unforced errors', higherIsBetter: false, of: (e) => e.me.unforcedShare },
  { id: 'depth', label: 'Rally balls landing deep', higherIsBetter: true, of: (e) => e.me.deep },
];

export type Direction = 'improving' | 'slipping' | 'steady' | 'notEnough';

export interface Trend {
  metric: TrendMetric;
  /** One value per match that has data, oldest first. */
  values: number[];
  recent: Ratio;
  earlier: Ratio;
  /** Matches in each group. */
  counts: { recent: number; earlier: number };
  direction: Direction;
}

export const RECENT_MATCHES = 5;
const MIN_MATCHES = 3;
const MIN_TOTAL = 20;

/**
 * How much more this rate varies between matches than coin-flip luck would make it (1 = no more),
 * measured inside each group so that a real change between groups doesn't count as noise.
 */
export function overdispersion(groups: readonly (readonly Ratio[])[]): number {
  let chi2 = 0;
  let dof = 0;
  groups.forEach((g) => {
    const all = sumRatios(g);
    const p = pct(all);
    if (p === null || p === 0 || p === 1 || g.length < 2) return;
    chi2 += g.reduce((s, r) => s + (r.made - r.total * p) ** 2 / (r.total * p * (1 - p)), 0);
    dof += g.length - 1;
  });
  return dof === 0 ? 1 : Math.max(1, chi2 / dof);
}

function changeZ(recent: readonly Ratio[], earlier: readonly Ratio[]): number {
  const a = sumRatios(recent);
  const b = sumRatios(earlier);
  const p = (a.made + b.made) / (a.total + b.total);
  const se = Math.sqrt(p * (1 - p) * (1 / a.total + 1 / b.total) * overdispersion([recent, earlier]));
  return se === 0 ? 0 : (a.made / a.total - b.made / b.total) / se;
}

/** One trend per metric. `evidence` is one entry per match, oldest first. */
export function findTrends(evidence: readonly Evidence[]): Trend[] {
  const usable = evidence.filter(isReliable);
  return TREND_METRICS.map((metric) => {
    const perMatch = usable.map(metric.of).filter((r) => r.total > 0);
    // With fewer than two full groups, split evenly rather than waiting for ten matches.
    const size = Math.min(RECENT_MATCHES, Math.floor(perMatch.length / 2));
    const recentAll = size ? perMatch.slice(-size) : perMatch;
    const earlierAll = size ? perMatch.slice(0, -size) : [];
    const recent = sumRatios(recentAll);
    const earlier = sumRatios(earlierAll);
    const enough = recentAll.length >= MIN_MATCHES && earlierAll.length >= MIN_MATCHES && Math.min(recent.total, earlier.total) >= MIN_TOTAL;
    const z = enough ? changeZ(recentAll, earlierAll) : 0;
    const better = metric.higherIsBetter ? z > 0 : z < 0;
    const direction: Direction = !enough ? 'notEnough' : Math.abs(z) < Z95 ? 'steady' : better ? 'improving' : 'slipping';
    return { metric, values: perMatch.map((r) => r.made / r.total), recent, earlier, counts: { recent: recentAll.length, earlier: earlierAll.length }, direction };
  });
}

export function describeTrend(t: Trend): string {
  const show = (r: Ratio): string => `${Math.round((100 * r.made) / Math.max(1, r.total))}%`;
  if (t.direction === 'notEnough') {
    if (t.values.length >= MIN_MATCHES * 2) return 'Too few of these points so far to compare.';
    return t.values.length === 0 ? 'Not recorded yet.' : `Needs ${MIN_MATCHES * 2} matches with this recorded; you have ${t.values.length}.`;
  }
  const change = `${show(t.recent)} in your last ${t.counts.recent} matches, ${show(t.earlier)} before`;
  if (t.direction === 'steady') return `${change}. No more than your normal ups and downs.`;
  return `${change}. That is a real change.`;
}
