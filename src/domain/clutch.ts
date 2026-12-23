/**
 * Clutch stats: how you play the points that matter. Pros call these "big points".
 *
 * - Deuce points: points played from deuce (or 40–40 at no-ad).
 * - Break points (both converted and saved) come from `stats.ts`; here we combine them.
 * - Tiebreak points won.
 * - Set/match points converted and saved.
 * - Bounce-back: points won straight after losing one. A high number means short memory.
 * - Clutch index: share of pressure points won minus share of all points won. Positive means
 *   you raise your level when it matters.
 */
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
  /** Pressure-point win share minus overall win share, in percentage points; null if too few. */
  clutchIndex: number | null;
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
  };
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
    if (pressure) s = { ...s, pressurePoints: add(s.pressurePoints, won) };
    if (i > 0 && match.points[contexts[i - 1].index].winner !== side) s = { ...s, bounceBack: add(s.bounceBack, won) };
  });
  const share = (x: Ratio) => x.made / x.total;
  const clutchIndex = s.pressurePoints.total >= 8 && s.allPoints.total ? Math.round((share(s.pressurePoints) - share(s.allPoints)) * 100) : null;
  return { ...s, clutchIndex };
}

export function describeClutch(index: number | null): string {
  if (index === null) return 'Play a few more big points to see how you handle pressure.';
  if (index >= 5) return 'You raise your level on big points.';
  if (index <= -5) return 'Big points slip away. Slow down between points: towel, breathe, pick a target.';
  return 'Steady: you play big points like any other.';
}
