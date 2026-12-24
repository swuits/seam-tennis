/**
 * Does Seam count the same things a human charter counts?
 *
 *   npx tsx scripts/analytics/check-stats.ts <charting-w-points-2020s.csv> <charting-w-stats-Overview.csv>
 *
 * Replays every charted match through Seam's scoring and stats, and compares each number with the
 * totals the Match Charting Project publishes for the same match.
 */
import { readFileSync } from 'node:fs';
import { replay } from '@/domain/scoring';
import { computeStats, SideStats } from '@/domain/stats';
import { DEFAULT_FORMAT, FinalSetRule, Side } from '@/domain/types';
import { loadCharts, parseCsv } from './charting';

const [pointsPath, overviewPath] = process.argv.slice(2);
if (!pointsPath || !overviewPath) throw new Error('usage: check-stats.ts <points.csv> <stats-Overview.csv>');

const charts = loadCharts(pointsPath);
const rows = parseCsv(readFileSync(overviewPath, 'utf8'));
const col = Object.fromEntries(rows[0].map((name, i) => [name, i]));

const FIELDS: [string, (s: SideStats, other: SideStats) => number][] = [
  ['serve_pts', (s) => s.servicePointsWon.total],
  ['aces', (s) => s.aces],
  ['dfs', (s) => s.doubleFaults],
  ['first_in', (s) => s.firstServeIn.made],
  ['first_won', (s) => s.firstServePointsWon.made],
  ['second_won', (s) => s.secondServePointsWon.made],
  ['bk_pts', (s) => s.breakPointsSaved.total],
  ['bp_saved', (s) => s.breakPointsSaved.made],
  ['return_pts_won', (s) => s.returnPointsWon.made],
  ['unforced', (s) => s.unforcedErrors + s.doubleFaults],
];
const tally = Object.fromEntries(FIELDS.map(([f]) => [f, { same: 0, n: 0, offBy: 0 }]));
let matches = 0;
let skipped = 0;
let uncoded = 0;
const finals: FinalSetRule[] = ['tiebreak', 'matchTiebreak', 'advantage'];

const totals = new Map<string, string[][]>();
rows.slice(1).forEach((r) => {
  if (r.length === rows[0].length && r[col.set] === 'Total') totals.set(r[0], [...(totals.get(r[0]) ?? []), r]);
});

totals.forEach((pair, id) => {
  const points = charts.get(id);
  if (!points || pair.length !== 2) return;
  if (points.some((x) => !x.coded)) {
    uncoded += 1;
    return;
  }
  const firstServer = points[0].server;
  // The files don't say how the deciding set was played: use the rule under which the match ends on its last point.
  const format = finals
    .flatMap((finalSet) => ([3, 5] as const).flatMap((bestOf) => [7, 10].map((tb) => ({ ...DEFAULT_FORMAT, bestOf, finalSet, matchTiebreakPoints: 10, tiebreakPoints: tb }))))
    .find((f) => {
      const r = replay(f, firstServer, points);
      return r.state.winner && r.contexts.length === points.length && r.contexts.every((c) => c.server === points[c.index].server);
    });
  if (!format) {
    skipped += 1;
    return;
  }
  matches += 1;
  const s = computeStats({ format, firstServer, points });
  pair.forEach((r, i) => {
    const side: Side = i === 0 ? 'me' : 'opp';
    FIELDS.forEach(([f, get]) => {
      const mine = get(s[side], s[side === 'me' ? 'opp' : 'me']);
      const theirs = Number(r[col[f]]);
      const t = tally[f];
      t.n += 1;
      t.offBy += Math.abs(mine - theirs);
      if (mine === theirs) t.same += 1;
    });
  });
});

console.log(`${matches} matches compared, ${uncoded} skipped (some points not described by the charter), ${skipped} skipped (retired, or no set format fits)\n`);
Object.entries(tally).forEach(([f, t]) => console.log(`${f.padEnd(16)}${((100 * t.same) / t.n).toFixed(1).padStart(6)}% identical   average gap ${(t.offBy / t.n).toFixed(3)}`));
