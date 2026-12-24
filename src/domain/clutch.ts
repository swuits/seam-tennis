/**
 * Clutch stats: how you play the points that matter. Pros call these "big points".
 *
 * - Deuce points: points played from deuce (or 40–40 at no-ad).
 * - Break points (both converted and saved) come from `stats.ts`; here we combine them.
 * - Tiebreak points won.
 * - Set/match points converted and saved.
 * - Bounce-back: points won straight after losing one. A high number means short memory.
 * - Clutch index: pressure points won, minus what your other points predict, in percentage
 *   points. The prediction allows for who served: most break points against you are on your
 *   serve and most of yours are on theirs, so comparing with "all points" would be unfair.
 * - Verdict: whether that gap is bigger than luck. A match has 10–40 pressure points, where ±10
 *   is ordinary luck, so most single matches honestly say "unclear".
 */
import { sumRatios, Z95 } from './analytics/confidence';
import { replay } from './scoring';
import { Ratio } from './stats';
import { Match, otherSide, Side } from './types';

export interface ClutchStats {
  deucePoints: Ratio;
  tiebreakPoints: Ratio;
  pressurePoints: Ratio;
  setPointsConverted: Ratio;
  setPointsSaved: Ratio;
  matchPointsConverted: Ratio;
  matchPointsSaved: Ratio;
  bounceBack: Ratio;
  allPoints: Ratio;
  /** Pressure points won minus the share your other points predict, in percentage points; null if too few. */
  clutchIndex: number | null;
  verdict: ClutchVerdict;
  split: PressureSplit;
}

export type ClutchVerdict = 'rises' | 'fades' | 'steady' | 'unclear' | 'tooFew';

/** Fewer pressure points than this say nothing. */
const MIN_PRESSURE = 8;
/** Gaps smaller than this are "steady" whatever the sample. */
const STEADY_WITHIN = 5;

/** One group of points: pressure and ordinary points won, split by who served. */
export interface PressureSplit {
  serve: { pressure: Ratio; other: Ratio };
  receive: { pressure: Ratio; other: Ratio };
}

/** Compare pressure points with what the same player's ordinary points predict. */
export function clutchFrom(split: PressureSplit): { clutchIndex: number | null; verdict: ClutchVerdict; z: number } {
  const groups = [split.serve, split.receive].filter((g) => g.pressure.total > 0);
  const n = groups.reduce((sum, g) => sum + g.pressure.total, 0);
  if (n < MIN_PRESSURE) return { clutchIndex: null, verdict: 'tooFew', z: 0 };
  let expected = 0;
  let variance = 0;
  let won = 0;
  groups.forEach(({ pressure, other }) => {
    // One imaginary win and loss keep a short baseline away from an impossible 0% or 100%.
    const p = (other.made + 1) / (other.total + 2);
    won += pressure.made;
    expected += p * pressure.total;
    // Luck on the pressure points, plus uncertainty in the baseline itself.
    variance += p * (1 - p) * (pressure.total + pressure.total ** 2 / (other.total + 2));
  });
  const clutchIndex = Math.round(((won - expected) / n) * 100);
  const z = (won - expected) / Math.sqrt(variance);
  if (Math.abs(clutchIndex) < STEADY_WITHIN) return { clutchIndex, verdict: 'steady', z };
  return { clutchIndex, verdict: z >= Z95 ? 'rises' : z <= -Z95 ? 'fades' : 'unclear', z };
}

const r = (): Ratio => ({ made: 0, total: 0 });
const add = (x: Ratio, made: boolean): Ratio => ({ made: x.made + (made ? 1 : 0), total: x.total + 1 });

export function computeClutch(match: Pick<Match, 'format' | 'firstServer' | 'points'>, side: Side = 'me'): ClutchStats {
  const { contexts, history } = replay(match.format, match.firstServer, match.points);
  let s: ClutchStats = {
    deucePoints: r(),
    tiebreakPoints: r(),
    pressurePoints: r(),
    setPointsConverted: r(),
    setPointsSaved: r(),
    matchPointsConverted: r(),
    matchPointsSaved: r(),
    bounceBack: r(),
    allPoints: r(),
    clutchIndex: null,
    verdict: 'tooFew',
    split: { serve: { pressure: r(), other: r() }, receive: { pressure: r(), other: r() } },
  };
  let split = s.split;
  contexts.forEach((ctx, i) => {
    const won = match.points[ctx.index].winner === side;
    const before = i === 0 ? null : history[i - 1];
    const game = before && !before.inTiebreak && before.lastEvent === 'point' ? before.game : { me: 0, opp: 0 };
    const deuce = !ctx.inTiebreak && game.me >= 3 && game.opp >= 3 && game.me === game.opp;
    const other = otherSide(side);
    s = { ...s, allPoints: add(s.allPoints, won) };
    if (deuce) s = { ...s, deucePoints: add(s.deucePoints, won) };
    if (ctx.inTiebreak) s = { ...s, tiebreakPoints: add(s.tiebreakPoints, won) };
    if (ctx.setPointFor === side) s = { ...s, setPointsConverted: add(s.setPointsConverted, won) };
    if (ctx.setPointFor === other) s = { ...s, setPointsSaved: add(s.setPointsSaved, won) };
    if (ctx.matchPointFor === side) s = { ...s, matchPointsConverted: add(s.matchPointsConverted, won) };
    if (ctx.matchPointFor === other) s = { ...s, matchPointsSaved: add(s.matchPointsSaved, won) };
    const pressure = deuce || ctx.isBreakPoint || ctx.inTiebreak || Boolean(ctx.setPointFor) || Boolean(ctx.matchPointFor);
    const role = ctx.server === side ? 'serve' : 'receive';
    const kind = pressure ? 'pressure' : 'other';
    split = { ...split, [role]: { ...split[role], [kind]: add(split[role][kind], won) } };
    if (pressure) s = { ...s, pressurePoints: add(s.pressurePoints, won) };
    if (i > 0 && match.points[contexts[i - 1].index].winner !== side) s = { ...s, bounceBack: add(s.bounceBack, won) };
  });
  const { clutchIndex, verdict } = clutchFrom(split);
  return { ...s, split, clutchIndex, verdict };
}

/** The same question over many matches, where there are enough big points to answer it. */
export function careerClutch(all: readonly ClutchStats[]): { pressurePoints: Ratio; clutchIndex: number | null; verdict: ClutchVerdict } {
  const total = (pick: (c: ClutchStats) => Ratio): Ratio => sumRatios(all.map(pick));
  const split: PressureSplit = {
    serve: { pressure: total((c) => c.split.serve.pressure), other: total((c) => c.split.serve.other) },
    receive: { pressure: total((c) => c.split.receive.pressure), other: total((c) => c.split.receive.other) },
  };
  const { clutchIndex, verdict } = clutchFrom(split);
  return { pressurePoints: total((c) => c.pressurePoints), clutchIndex, verdict };
}

export function describeClutch(index: number | null, verdict: ClutchVerdict): string {
  if (index === null || verdict === 'tooFew') return 'Play a few more big points to see how you handle pressure.';
  if (verdict === 'rises') return 'You raise your level on big points.';
  if (verdict === 'fades') return 'Big points slip away. Slow down between points: towel, breathe, pick a target.';
  if (verdict === 'steady') return 'Steady: you play big points like any other.';
  return `${index > 0 ? 'Better' : 'Worse'} than usual on big points, but by no more than luck would explain.`;
}
