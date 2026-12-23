/**
 * Seam rating: a personal Elo that, like UTR, rewards *how much* you won by, not just whether
 * you won. Each finished match is scored by the share of games won (a 6–0 6–0 is 1.0, a
 * 7–6 6–7 7–6 about 0.51), compared with the expected share from the two ratings.
 *
 *   expected = 1 / (1 + 10^((Ropp − Rme) / 400))
 *   actual   = gamesWon / gamesPlayed   (a match-tiebreak set counts as one game)
 *   R'       = R + K · (actual − expected)
 *
 * Everyone starts at 1500. Opponents are rated by the same matches, so beating someone who
 * has been beating you is worth more. K is 40 for the first 5 matches (settling in), then 24.
 */
import { replay } from './scoring';
import { Match } from './types';

export const START_RATING = 1500;
const K_NEW = 40;
const K = 24;
const SETTLING = 5;

export const expectedShare = (me: number, opp: number): number => 1 / (1 + 10 ** ((opp - me) / 400));

export interface RatingPoint {
  matchId: string;
  date: string;
  rating: number;
  delta: number;
  opponentName: string;
}

export interface RatingResult {
  rating: number;
  history: RatingPoint[];
  opponents: Record<string, number>;
  /** Best rating reached. */
  peak: number;
}

const keyFor = (m: Match): string => m.opponentId ?? m.opponentName.trim().toLowerCase();

/** Share of games won, or null for matches without a winner or without games. */
export function gameShare(m: Pick<Match, 'format' | 'firstServer' | 'points'>): number | null {
  const { state } = replay(m.format, m.firstServer, m.points);
  if (!state.winner) return null;
  let won = 0;
  let total = 0;
  state.sets.forEach((s) => {
    if (s.isMatchTiebreak) {
      total += 1;
      if (s.winner === 'me') won += 1;
    } else {
      won += s.me;
      total += s.me + s.opp;
    }
  });
  return total ? won / total : null;
}

export function computeRating(matches: readonly Match[]): RatingResult {
  let me = START_RATING;
  let peak = START_RATING;
  const opponents: Record<string, number> = {};
  const history: RatingPoint[] = [];
  [...matches]
    .filter((m) => m.status !== 'live')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .forEach((m) => {
      const share = gameShare(m);
      if (share === null) return;
      const key = keyFor(m);
      const opp = opponents[key] ?? START_RATING;
      const exp = expectedShare(me, opp);
      const k = history.length < SETTLING ? K_NEW : K;
      const delta = k * (share - exp);
      me += delta;
      opponents[key] = opp - delta;
      peak = Math.max(peak, me);
      history.push({ matchId: m.id, date: m.createdAt, rating: Math.round(me), delta: Math.round(delta), opponentName: m.opponentName });
    });
  return { rating: Math.round(me), history, opponents: Object.fromEntries(Object.entries(opponents).map(([k, v]) => [k, Math.round(v)])), peak: Math.round(peak) };
}

/** Plain-language read of a rating gap, for the head-to-head screen. */
export function matchupNote(me: number, opp: number): string {
  const share = expectedShare(me, opp);
  const pct = Math.round(share * 100);
  if (Math.abs(me - opp) < 25) return `Dead even: expect a ${pct}–${100 - pct} split of games.`;
  return share > 0.5 ? `You’re favoured: expect to win about ${pct}% of games.` : `Underdog: expect about ${pct}% of games. Make them earn it.`;
}
