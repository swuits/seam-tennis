/**
 * How likely you are to win the match from a given score, assuming both players win 62% of the
 * points they serve (a typical club-level figure) and sets still to come are a coin toss. It is
 * not a forecast: it exists to find the point that swung a finished match the most.
 */
import { applyPoint, currentServer, initialState, ScoreState, setsToWin } from './scoring';
import { MatchFormat, otherSide, Point, Side } from './types';

const SERVE = 0.62;
const HALF = 0.5;

/** Chance that a player who wins each point with probability `p` takes the game from `a`-`b`. */
export function gameChance(a: number, b: number, p: number, noAd: boolean): number {
  if (a >= 3 && b >= 3) {
    if (noAd) return a > b ? 1 : a < b ? 0 : p;
    const deuce = (p * p) / (p * p + (1 - p) ** 2);
    if (a === b) return deuce;
    if (Math.abs(a - b) > 1) return a > b ? 1 : 0;
    return a > b ? p + (1 - p) * deuce : p * deuce;
  }
  if (a >= 4) return 1;
  if (b >= 4) return 0;
  return p * gameChance(a + 1, b, p, noAd) + (1 - p) * gameChance(a, b + 1, p, noAd);
}

/** The same for a tiebreak to `target`, where serve alternates and evens out. */
export function tiebreakChance(a: number, b: number, target: number): number {
  const table = new Map<number, number>();
  const at = (x: number, y: number): number => {
    if (x >= target && x - y > 1) return 1;
    if (y >= target && y - x > 1) return 0;
    if (x >= target - 1 && y >= target - 1) return x === y ? HALF : x > y ? 0.75 : 0.25;
    const key = x * 100 + y;
    const known = table.get(key);
    if (known !== undefined) return known;
    const value = (at(x + 1, y) + at(x, y + 1)) / 2;
    table.set(key, value);
    return value;
  };
  return at(a, b);
}

/** Chance of winning a set from `a`-`b` in games, before its next game is served. */
function setChance(a: number, b: number, mine: boolean, games: number, hold: number): number {
  if (Math.max(a, b) >= games && Math.abs(a - b) > 1) return a > b ? 1 : 0;
  if (a > games || b > games) return a > b ? 1 : 0;
  if (a === games && b === games) return HALF;
  const win = mine ? hold : 1 - hold;
  return win * setChance(a + 1, b, !mine, games, hold) + (1 - win) * setChance(a, b + 1, !mine, games, hold);
}

const setsChance = (mine: number, theirs: number, need: number): number =>
  mine >= need ? 1 : theirs >= need ? 0 : (setsChance(mine + 1, theirs, need) + setsChance(mine, theirs + 1, need)) / 2;

/** Your chance of winning the match, 0..1. */
export function winChance(state: ScoreState, format: MatchFormat): number {
  if (state.winner) return state.winner === 'me' ? 1 : 0;
  const set = state.sets[state.sets.length - 1];
  const mine = currentServer(state) === 'me';
  const { me, opp } = state.game;
  let takeSet: number;
  if (state.inTiebreak) {
    takeSet = tiebreakChance(me, opp, set.isMatchTiebreak ? format.matchTiebreakPoints : format.tiebreakPoints);
  } else {
    const hold = gameChance(0, 0, SERVE, format.noAd);
    const game = mine ? gameChance(me, opp, SERVE, format.noAd) : 1 - gameChance(opp, me, SERVE, format.noAd);
    // A long advantage set is worth the same at 9-8 as at 6-5.
    const extra = Math.max(0, Math.min(set.me, set.opp) - (format.gamesPerSet - 1));
    const [a, b] = [set.me - extra, set.opp - extra];
    takeSet = game * setChance(a + 1, b, !mine, format.gamesPerSet, hold) + (1 - game) * setChance(a, b + 1, !mine, format.gamesPerSet, hold);
  }
  const need = setsToWin(format);
  const { me: x, opp: y } = state.setsWon;
  return takeSet * setsChance(x + 1, y, need) + (1 - takeSet) * setsChance(x, y + 1, need);
}

export interface TurningPoint {
  /** Index in the match's points. */
  index: number;
  winner: Side;
  /** The winner's chance of winning the match before and after the point. */
  before: number;
  after: number;
}

/** The point that swung a finished match the most towards the player who won it. */
export function turningPoint(format: MatchFormat, firstServer: Side, points: readonly Point[]): TurningPoint | null {
  const first = initialState(format, firstServer);
  const walk = points.reduce(
    (acc, p) => {
      if (acc.state.winner) return acc;
      const state = applyPoint(acc.state, format, p.winner);
      return { state, chances: [...acc.chances, winChance(state, format)] };
    },
    { state: first, chances: [winChance(first, format)] },
  );
  const winner = walk.state.winner;
  if (!winner) return null;
  const share = walk.chances.map((c) => (winner === 'me' ? c : 1 - c));
  const index = share.slice(1).reduce((best, after, i) => (after - share[i] > share[best + 1] - share[best] ? i : best), 0);
  if (points[index].winner === otherSide(winner)) return null;
  return { index, winner, before: share[index], after: share[index + 1] };
}
