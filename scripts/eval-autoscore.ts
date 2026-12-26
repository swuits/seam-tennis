/**
 * Auto-scoring accuracy check against a hand-charted match.
 *
 *   npx tsx scripts/eval-autoscore.ts <vision.json> <charting-points.csv> <match_id> [--points N]
 *
 * --points N: the video covers only the first N charted points (a partial recording).
 * --times F --near-start me|opp: F is a JSON array of when the scoreboard showed the score after
 *   each point (from scripts/scoreboard-times, null if unseen); enables time-based matching and a
 *   rally-level check that gives Seam the true server and ends ("who started at the near end").
 *
 * Ground truth comes from the Match Charting Project (github.com/JeffSackmann/tennis_MatchChartingProject),
 * where volunteers chart every point of a match. Player 1 in the chart is "me".
 *
 * Seam gets only what a user would type: the format and who served first. It is told nothing
 * about rallies, timestamps or the score.
 */
import { readFileSync } from 'node:fs';
import { autoScore, AutoPoint, End, inferPoint, otherEnd, rallyWindowsFrom } from '@/domain/autoscore';
import { alignByTime, alignPoints, gameWinners, TruthPoint } from '@/domain/evaluation';
import { currentServer, replay, scoreLine } from '@/domain/scoring';
import { computeStats } from '@/domain/stats';
import { DEFAULT_FORMAT, Point, Side } from '@/domain/types';
import { VisionResult } from '@/domain/vision';

const [visionPath, csvPath, matchId] = process.argv.slice(2);
const limitArg = process.argv.indexOf('--points');
const limit = limitArg > 0 ? Number(process.argv[limitArg + 1]) : Infinity;
const argOf = (flag: string): string | undefined => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined);
const timesPath = argOf('--times');
const nearStart = (argOf('--near-start') ?? 'me') as Side;
if (!visionPath || !csvPath || !matchId) {
  console.error('usage: tsx scripts/eval-autoscore.ts <vision.json> <points.csv> <match_id>');
  process.exit(2);
}

/** Minimal CSV parser (the charting files quote fields that contain commas). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

// Charting notation: optional 'c' per let, a serve direction digit (4 wide, 5 body, 6 T, 0 unknown),
// '+' for serve-and-volley; a fault ends in an error letter (n net, w wide, d deep, x both, g foot
// fault, e unknown, ! shank) or is 'V' (time violation); an ace is the serve followed by '*'.
const isFault = (code: string): boolean => /^c*[0-6]?\+?[nwdxge!]$/.test(code) || /^c*V$/.test(code);
const isAce = (code: string): boolean => /^c*[0-6]\+?\*$/.test(code);

const rows = parseCsv(readFileSync(csvPath, 'utf8'));
const head = rows[0];
const col = (name: string) => head.indexOf(name);
const truth: TruthPoint[] = rows
  .slice(1)
  .filter((r) => r[col('match_id')] === matchId)
  .slice(0, limit)
  .map((r) => {
    const server: Side = r[col('Svr')] === '1' ? 'me' : 'opp';
    const first = r[col('1st')] ?? '';
    const second = r[col('2nd')] ?? '';
    const winner: Side = r[col('PtWinner')] === '1' ? 'me' : 'opp';
    const firstIn = !isFault(first);
    const df = !firstIn && isFault(second);
    return { server, winner, firstIn, ace: firstIn ? isAce(first) : isAce(second), doubleFault: df };
  });
if (truth.length === 0) {
  console.error(`no points for ${matchId}`);
  process.exit(1);
}

const vision = JSON.parse(readFileSync(visionPath, 'utf8')) as VisionResult;
const firstServer = truth[0].server;
const result = autoScore({ format: DEFAULT_FORMAT, firstServer }, vision as never, (i) => `p${i}`);
const predicted: AutoPoint[] = result.points;

const truthAsPoints: Point[] = truth.map((t, i) => ({
  id: `t${i}`,
  winner: t.winner,
  serve: t.doubleFault ? 'double' : t.firstIn ? 'first' : 'second',
  outcome: t.ace ? 'ace' : t.doubleFault ? 'doubleFault' : undefined,
}));

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const al = alignPoints(truth, predicted);
const statsOf = (points: Point[]) => computeStats({ format: DEFAULT_FORMAT, firstServer, points });
const lineOf = (points: Point[]) => scoreLine(replay(DEFAULT_FORMAT, firstServer, points).state, DEFAULT_FORMAT);
const truthStats = statsOf(truthAsPoints);
const seamStats = statsOf(predicted);
const pctR = (r: { made: number; total: number }) => (r.total ? r.made / r.total : null);

console.log(`\nMatch: ${matchId}`);
console.log(`Vision: ${vision.bounces.length} bounces, ${vision.hits.length} audio hits, ${(vision.shots ?? []).length} shots, ball visible ${vision.stats?.ballVisiblePct ?? '?'}%`);
console.log(`\n                 Actual            Seam`);
console.log(`Final score      ${lineOf(truthAsPoints).padEnd(18)}${lineOf(predicted)}`);
console.log(`Points           ${String(truth.length).padEnd(18)}${predicted.length}`);
const row = (label: string, a: string, b: string) => console.log(`${label.padEnd(17)}${a.padEnd(18)}${b}`);
row('Points won (1/2)', `${truthStats.me.pointsWon}–${truthStats.opp.pointsWon}`, `${seamStats.me.pointsWon}–${seamStats.opp.pointsWon}`);
row('Aces (1/2)', `${truthStats.me.aces}–${truthStats.opp.aces}`, `${seamStats.me.aces}–${seamStats.opp.aces}`);
row('Double faults', `${truthStats.me.doubleFaults}–${truthStats.opp.doubleFaults}`, `${seamStats.me.doubleFaults}–${seamStats.opp.doubleFaults}`);
row('1st serve in', `${pct(pctR(truthStats.me.firstServeIn))}–${pct(pctR(truthStats.opp.firstServeIn))}`, `${pct(pctR(seamStats.me.firstServeIn))}–${pct(pctR(seamStats.opp.firstServeIn))}`);
row('Games won', `${truthStats.me.gamesWon}–${truthStats.opp.gamesWon}`, `${seamStats.me.gamesWon}–${seamStats.opp.gamesWon}`);
const ratioRow = (label: string, pick: (s: typeof truthStats.me) => { made: number; total: number }) =>
  row(label, `${pick(truthStats.me).made}/${pick(truthStats.me).total}–${pick(truthStats.opp).made}/${pick(truthStats.opp).total}`, `${pick(seamStats.me).made}/${pick(seamStats.me).total}–${pick(seamStats.opp).made}/${pick(seamStats.opp).total}`);
ratioRow('1st serves in', (x) => x.firstServeIn);
ratioRow('1st serve won', (x) => x.firstServePointsWon);
ratioRow('2nd serve won', (x) => x.secondServePointsWon);
ratioRow('Break pts won', (x) => x.breakPointsWon);
ratioRow('Return pts won', (x) => x.returnPointsWon);

if (result.broadcast) {
  // Point-for-point comparison: the scoreboard gives exactly the real points, in order.
  const n = Math.min(truth.length, predicted.length);
  let winners = 0;
  let serves = 0;
  let servesKnown = 0;
  const conf: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const t = truth[i];
    const p = predicted[i];
    if (t.winner === p.winner) winners += 1;
    const ts = t.doubleFault ? 'double' : t.firstIn ? 'first' : 'second';
    if (p.serve) {
      servesKnown += 1;
      if (p.serve === ts) serves += 1;
    }
    const key = `${ts}→${p.serve ?? '?'}`;
    conf[key] = (conf[key] ?? 0) + 1;
  }
  const truthAces = truth.filter((t) => t.ace).length;
  const seamAces = predicted.filter((p) => p.outcome === 'ace').length;
  const bothAces = truth.filter((t, i) => t.ace && predicted[i]?.outcome === 'ace').length;
  const truthDf = truth.filter((t) => t.doubleFault).length;
  const seamDf = predicted.filter((p) => p.outcome === 'doubleFault').length;
  const bothDf = truth.filter((t, i) => t.doubleFault && predicted[i]?.outcome === 'doubleFault').length;
  console.log(`\nBroadcast scoreboard: ${result.broadcast.names?.join(' / ') ?? '?'} (match ${result.broadcast.complete ? 'complete' : 'incomplete'})`);
  console.log(`  points: ${predicted.length} of ${truth.length}; winner right on ${winners} of ${n} (${pct(winners / n)})`);
  console.log(`  serve (first / second / double) right on ${serves} of ${servesKnown} with a reading (${pct(servesKnown ? serves / servesKnown : null)}); ${n - servesKnown} unread`);
  console.log(`  serve confusion (truth→Seam): ${Object.entries(conf).sort().map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log(`  aces: real ${truthAces}, Seam ${seamAces}, both ${bothAces}; double faults: real ${truthDf}, Seam ${seamDf}, both ${bothDf}`);
}
console.log(`\nWho won each game (M = player 1, O = player 2):`);
console.log(`  actual  ${gameWinners(DEFAULT_FORMAT, firstServer, truthAsPoints).join(' | ')}`);
console.log(`  Seam    ${gameWinners(DEFAULT_FORMAT, firstServer, predicted).join(' | ')}`);
console.log(`\nPoint by point (aligned in order):`);
console.log(`  found ${al.matched} of ${truth.length} real points; ${al.extra} extra (not a real point); ${al.missed} missed`);
console.log(`  winner right on ${al.winnerRight} of ${al.matched} found points (${pct(al.matched ? al.winnerRight / al.matched : null)})`);
console.log(`  flagged "Check this": ${result.needsReview.length}; of the wrong calls, ${al.wrongFlagged} were flagged`);
const methods = predicted.reduce<Record<string, number>>((acc, p) => ({ ...acc, [p.auto.method]: (acc[p.auto.method] ?? 0) + 1 }), {});
console.log(`  how Seam decided: ${Object.entries(methods).map(([k, v]) => `${k} ${v}`).join(', ')}`);

if (timesPath) {
  const times = (JSON.parse(readFileSync(timesPath, 'utf8')) as (number | null)[]).slice(0, truth.length);
  const t = alignByTime(times, predicted, truth);
  console.log(`\nMatched by time (scoreboard timings known for ${t.timed} points):`);
  console.log(`  found ${t.found}; missed ${t.missed}; ${t.extra} detected points were not real points`);
  console.log(`  winner right on ${t.winnerRight} of ${t.found} found (${pct(t.found ? t.winnerRight / t.found : null)})  ← what you'd see`);

  // Rally-level: same windows, but Seam is told the true server, service court and ends.
  const { history } = replay(DEFAULT_FORMAT, firstServer, truthAsPoints);
  const windows = rallyWindowsFrom(vision.hits, vision.views);
  const shots = [...(vision.shots ?? [])].sort((a, b) => a.t - b.t);
  const inWin = <T extends { t: number }>(xs: T[], w: { startT: number; endT: number }) => xs.filter((x) => x.t >= w.startT && x.t <= w.endT + 1);
  let meEnd: End = nearStart === 'me' ? 'near' : 'far';
  let right = 0;
  let n = 0;
  const methods: Record<string, [number, number]> = {};
  truth.forEach((tp, k) => {
    const before = k === 0 ? replay(DEFAULT_FORMAT, firstServer, []).state : history[k - 1];
    const m = t.matches[k];
    if (m !== null) {
      const w = windows.find((x) => Math.abs(x.endT - (predicted[m].endT as number)) < 0.01) ?? { startT: predicted[m].startT as number, endT: predicted[m].endT as number };
      const serverEnd = currentServer(before) === 'me' ? meEnd : otherEnd(meEnd);
      const deuce = (before.game.me + before.game.opp) % 2 === 0;
      const inf = inferPoint(inWin(shots, w), inWin(vision.bounces, w), serverEnd, deuce);
      const winner: Side = inf.winner === meEnd ? 'me' : 'opp';
      n += 1;
      const ok = winner === tp.winner;
      if (ok) right += 1;
      const r = methods[inf.method] ?? [0, 0];
      methods[inf.method] = [r[0] + (ok ? 1 : 0), r[1] + 1];
    }
    if (history[k].changeEnds) meEnd = otherEnd(meEnd);
  });
  console.log(`  with the true server and ends: winner right on ${right} of ${n} (${pct(n ? right / n : null)})  ← the vision itself`);
  console.log(`  by method: ${Object.entries(methods).map(([k, [a, b]]) => `${k} ${a}/${b}`).join(', ')}`);
}
