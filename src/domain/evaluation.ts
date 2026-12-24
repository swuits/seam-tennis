/**
 * Measuring auto-scoring against a known match (used by scripts/eval-autoscore.ts).
 *
 * Charted matches have no timestamps, so points are lined up by order: a global alignment
 * (Needleman–Wunsch) where pairing two points costs nothing if the winner agrees and a little
 * if not, and skipping a point on either side costs more. Pairs = points Seam found; skipped
 * truth = points missed; skipped predictions = things Seam scored that weren't points
 * (replays, warm-up rallies).
 */
import { replay } from './scoring';
import { MatchFormat, Point, Side } from './types';

export interface TruthPoint {
  server: Side;
  winner: Side;
  firstIn: boolean;
  ace: boolean;
  doubleFault: boolean;
}

export interface Alignment {
  matched: number;
  winnerRight: number;
  missed: number;
  extra: number;
  /** Wrong calls among matched points that Seam had flagged for a check. */
  wrongFlagged: number;
  /** [truthIndex | null, predictedIndex | null] in order. */
  pairs: [number | null, number | null][];
}

const GAP = -2;
const SAME = 2;
const DIFF = -1;

export function alignPoints(truth: readonly Pick<TruthPoint, 'winner'>[], predicted: readonly (Pick<Point, 'winner'> & { auto?: { confidence: number } })[], reviewBelow = 0.6): Alignment {
  const n = truth.length;
  const m = predicted.length;
  const score: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j * GAP : j === 0 ? i * GAP : 0)));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const pair = score[i - 1][j - 1] + (truth[i - 1].winner === predicted[j - 1].winner ? SAME : DIFF);
      score[i][j] = Math.max(pair, score[i - 1][j] + GAP, score[i][j - 1] + GAP);
    }
  }
  const pairs: [number | null, number | null][] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && score[i][j] === score[i - 1][j - 1] + (truth[i - 1].winner === predicted[j - 1].winner ? SAME : DIFF)) {
      pairs.push([i - 1, j - 1]);
      i--;
      j--;
    } else if (i > 0 && score[i][j] === score[i - 1][j] + GAP) {
      pairs.push([i - 1, null]);
      i--;
    } else {
      pairs.push([null, j - 1]);
      j--;
    }
  }
  pairs.reverse();
  const both = pairs.filter((p): p is [number, number] => p[0] !== null && p[1] !== null);
  const wrong = both.filter(([a, b]) => truth[a].winner !== predicted[b].winner);
  return {
    matched: both.length,
    winnerRight: both.length - wrong.length,
    missed: pairs.filter((p) => p[1] === null).length,
    extra: pairs.filter((p) => p[0] === null).length,
    wrongFlagged: wrong.filter(([, b]) => (predicted[b].auto?.confidence ?? 1) < reviewBelow).length,
    pairs,
  };
}

/** Who won each game, set by set, e.g. ["MMOMOMMOM", "OM…"]. Unfinished games are left out. */
export function gameWinners(format: MatchFormat, firstServer: Side, points: readonly Pick<Point, 'winner'>[]): string[] {
  const { history } = replay(format, firstServer, points as Point[]);
  const sets: string[] = [''];
  history.forEach((s) => {
    if (s.lastEvent === 'point' || s.lastEvent === 'start' || !s.lastEventWinner) return;
    sets[sets.length - 1] += s.lastEventWinner === 'me' ? 'M' : 'O';
    if (s.lastEvent === 'set') sets.push('');
  });
  return sets.filter(Boolean);
}

export interface TimedAlignment {
  /** Real points with a known time that Seam found (a detected point ended inside its interval). */
  found: number;
  winnerRight: number;
  /** Real points with a known time where Seam detected nothing. */
  missed: number;
  /** Detected points that don't belong to any real point (replays, warm-up, crowd noise). */
  extra: number;
  /** Real points that could be timed. */
  timed: number;
  /** Per real point: index of the matched prediction, or null. */
  matches: (number | null)[];
}

/**
 * Line predictions up with real points by time. `scoreTimes[k]` is when the scoreboard showed the
 * score after point k (null when unknown); point k was played between update k-1 and update k,
 * so a prediction whose window ends in (scoreTimes[k-1], scoreTimes[k] + slack] belongs to it. If
 * several do, the last one is the point itself and the others count as extra.
 */
export function alignByTime(scoreTimes: readonly (number | null)[], predicted: readonly (Pick<Point, 'winner' | 'endT'>)[], truth: readonly Pick<TruthPoint, 'winner'>[], slack = 1): TimedAlignment {
  const matches: (number | null)[] = scoreTimes.map(() => null);
  let found = 0;
  let winnerRight = 0;
  let timed = 0;
  scoreTimes.forEach((t, k) => {
    const prev = k === 0 ? -Infinity : scoreTimes[k - 1];
    if (t === null || prev === null) return;
    timed += 1;
    const inside = predicted.map((p, i) => ({ p, i })).filter(({ p }) => p.endT !== undefined && (p.endT as number) > prev && (p.endT as number) <= t + slack);
    const last = inside[inside.length - 1];
    if (!last) return;
    matches[k] = last.i;
    found += 1;
    if (last.p.winner === truth[k].winner) winnerRight += 1;
  });
  const claimed = new Set(matches.filter((m): m is number => m !== null));
  return { found, winnerRight, missed: timed - found, extra: predicted.length - claimed.size, timed, matches };
}
