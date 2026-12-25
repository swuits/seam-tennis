/** Words for a score: the sentence screen readers get, and the short line on the net. */
import { currentServer, gameDisplay, pointContext, ScoreState } from './scoring';
import { MatchFormat, Side } from './types';

export type Names = Record<Side, string>;

/** The sets worth showing: finished ones, and the one being played. */
export const shownSets = (state: ScoreState): ScoreState['sets'] =>
  state.sets.filter((s, i) => s.winner || s.me + s.opp > 0 || i === state.sets.length - 1);

/** Games in each shown set for one player (points, for a match tiebreak). */
export const setScores = (state: ScoreState, side: Side): number[] =>
  shownSets(state).map((s) => (s.isMatchTiebreak ? (s.tiebreak?.[side] ?? 0) : s[side]));

/** The whole score as one sentence. */
export function scoreSummary(state: ScoreState, format: MatchFormat, names: Names): string {
  const mine = setScores(state, 'me').join(', ');
  const theirs = setScores(state, 'opp').join(', ');
  if (state.winner) return `Match over. ${names[state.winner]} wins. Sets: ${names.me} ${mine}; ${names.opp} ${theirs}.`;
  const game = gameDisplay(state, format);
  return `${names.me} ${mine}. ${names.opp} ${theirs}. ${state.inTiebreak ? 'Tiebreak' : 'Game'} score ${game.me} ${game.opp}${game.call ? `, ${game.call}` : ''}. ${names[currentServer(state)]} serving.`;
}

/** What matters about the next point: "Break point, Carlos", "Deuce", or who serves. */
export function pointStatus(state: ScoreState, format: MatchFormat, names: Names): string {
  if (state.winner) return `${names[state.winner]} wins the match`;
  const next = pointContext(state, format, 0);
  if (next.matchPointFor) return `Match point, ${names[next.matchPointFor]}`;
  if (next.setPointFor) return `Set point, ${names[next.setPointFor]}`;
  const { call } = gameDisplay(state, format);
  if (call === 'Deuce' || call === 'Deciding point') return call;
  if (next.isBreakPoint) return `Break point, ${names[next.server === 'me' ? 'opp' : 'me']}`;
  return state.inTiebreak ? 'Tiebreak' : `${names[next.server]} to serve`;
}
