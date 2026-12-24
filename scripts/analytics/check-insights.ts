/**
 * Do takeaways and trends hold up? Uses real players with many charted matches.
 *
 *   npx tsx scripts/analytics/check-insights.ts <charting-w-points-2020s.csv>
 *
 * For each player, find takeaways in half of their matches (every other one), then look at the
 * same numbers in the other half, which Seam hasn't seen. A takeaway "holds" when the unseen half
 * leans the same way. A made-up takeaway would hold about 50% of the time.
 */
import { Evidence, matchEvidence, sumEvidence } from '@/domain/analytics/evidence';
import { findInsights } from '@/domain/analytics/insights';
import { DEFAULT_FORMAT, Point, Side, otherSide } from '@/domain/types';
import { loadCharts } from './charting';

const MIN_MATCHES = 10;
const options = { firstServeGoal: 0.6, opponent: 'your opponents' };
const flip = (p: Point): Point => ({ ...p, winner: otherSide(p.winner) });

const byPlayer = new Map<string, Evidence[]>();
let perMatch = { matches: 0, clear: 0, watch: 0 };
loadCharts(process.argv[2]).forEach((points, id) => {
  if (points.length < 60 || points.some((p) => !p.coded)) return;
  id.split('-').slice(-2).forEach((name, i) => {
    const firstServer: Side = i === 0 ? points[0].server : otherSide(points[0].server);
    const e = matchEvidence({ format: DEFAULT_FORMAT, firstServer, points: i === 0 ? points : points.map(flip) });
    byPlayer.set(name, [...(byPlayer.get(name) ?? []), e]);
    const found = findInsights(e, options);
    perMatch = { matches: perMatch.matches + 1, clear: perMatch.clear + found.filter((x) => x.strength === 'clear').length, watch: perMatch.watch + found.filter((x) => x.strength === 'watch').length };
  });
});
console.log(`single matches: ${perMatch.matches}; clear takeaways per match ${(perMatch.clear / perMatch.matches).toFixed(2)}, worth watching ${(perMatch.watch / perMatch.matches).toFixed(2)}`);

/** The same rules with the bar removed, so a lean of any size is reported. */
const lean = (e: Evidence, id: string): string | undefined => findInsights(e, { ...options, minZ: 0 }).find((x) => x.id === id)?.title;
const tally: Record<string, Record<string, [number, number]>> = { clear: {}, watch: {} };
let players = 0;
byPlayer.forEach((all) => {
  if (all.length < MIN_MATCHES) return;
  players += 1;
  const seen = sumEvidence(all.filter((_, i) => i % 2 === 0)) as Evidence;
  const unseen = sumEvidence(all.filter((_, i) => i % 2 === 1)) as Evidence;
  findInsights(seen, options).forEach((x) => {
    const group = tally[x.strength];
    const [held, n] = group[x.id] ?? [0, 0];
    group[x.id] = [held + (lean(unseen, x.id) === x.title ? 1 : 0), n + 1];
  });
});
console.log(`\n${players} players with ${MIN_MATCHES}+ matches. Does the takeaway hold in matches Seam hasn't seen?`);
Object.entries(tally).forEach(([strength, group]) => {
  const [h, n] = Object.values(group).reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);
  console.log(`  ${strength}: ${h} of ${n} (${Math.round((100 * h) / Math.max(1, n))}%)  ${Object.entries(group).map(([id, [a, b]]) => `${id} ${a}/${b}`).join(', ')}`);
});
