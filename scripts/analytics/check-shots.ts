/**
 * How good are per-player shots on a real match? Compares them with a hand-made chart (serve
 * direction, rally length) and, when given, the stadium's radar speeds.
 *
 *   npx tsx scripts/analytics/check-shots.ts <vision.json> <points.csv> <match_id> <truth-times.json> [speedboard.json]
 *
 * truth-times.json: when the scoreboard showed the score after each point, null if never seen.
 */
import { readFileSync } from 'node:fs';
import { median } from '@/domain/analytics/confidence';
import { matchShots } from '@/domain/analytics/shots';
import { DEFAULT_FORMAT, Point } from '@/domain/types';
import { loadCharts } from './charting';

const [visionPath, csv, id, timesPath, radarPath] = process.argv.slice(2);
const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const chart = loadCharts(csv).get(id) ?? [];
const times: (number | null)[] = json(timesPath);
const LONGEST_POINT = 40;
const points: Point[] = chart.map((p, i) => {
  const before = i === 0 ? 0 : times[i - 1];
  const after = times[i];
  return { id: p.id, winner: p.winner, ...(before != null && after != null ? { startT: Math.max(before, after - LONGEST_POINT), endT: after - 0.5 } : {}) };
});
const result = matchShots({ kind: 'singles', format: DEFAULT_FORMAT, firstServer: chart[0].server, points }, json(visionPath));
console.log('quality', result.quality);

const serves = result.shots.filter((s) => s.kind === 'serve');
const inPlay = serves.filter((s) => s.call.call !== 'out' && s.direction);
const right = inPlay.filter((s) => chart[s.pointIndex].direction === s.direction).length;
console.log(`serves ${serves.length}; direction right on ${right} of ${inPlay.length}`);
const gaps = Object.entries(result.rallyLengths).map(([i, n]) => n - (chart[Number(i)].rallyLength ?? 0));
const within = (k: number) => gaps.filter((g) => Math.abs(g) <= k).length;
console.log(`rally length: ${gaps.length} points, exact ${within(0)}, within one ${within(1)}, median error ${median(gaps)}`);
if (radarPath) {
  const radar: { unit: string; events: [number, number][] } = json(radarPath);
  const toKmh = radar.unit === 'mph' ? 1.609344 : 1;
  serves.filter((s) => s.kmh).forEach((s) => {
    const e = radar.events.find(([t]) => t > s.t - 1 && t < s.t + 3);
    if (e) console.log(`  serve ${s.by} at ${s.t.toFixed(0)}s: Seam ${s.kmh} km/h average, radar ${Math.round(e[1] * toKmh)}`);
  });
  const top = Math.max(0, ...serves.map((s) => s.kmh ?? 0));
  console.log(`fastest shown: ${top}; radar fastest ${Math.round(Math.max(...radar.events.map((e) => e[1])) * toKmh)}`);
}
