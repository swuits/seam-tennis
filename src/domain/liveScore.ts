/** Builds the live-score summary shown on the Lock Screen / Dynamic Island. */
import { currentServer, gameDisplay, pointContext, replay } from './scoring';
import { Match } from './types';

/** What the lock-screen / Dynamic Island live score shows. Plain strings so the widget stays dumb. */
export interface LiveScoreProps {
  me: string;
  opp: string;
  /** Completed and current sets, e.g. "6-4 3-2". */
  sets: string;
  /** Current game, e.g. "30-15", "Ad-40", "Deuce", or a tiebreak count "5-4". */
  game: string;
  meServing: boolean;
  /** Short status line, e.g. "Set 2 · Break point". */
  status: string;
}

/** Scoreboard-style names: "Carlos Alcaraz Garfia" → "Carlos G.". */
export function shortName(name: string, max = 14): string {
  const clean = name.trim();
  if (clean.length <= max) return clean;
  const words = clean.split(/\s+/);
  const initial = words.length > 1 ? `${words[0]} ${words[words.length - 1][0]}.` : '';
  return initial && initial.length <= max ? initial : `${clean.slice(0, max - 1)}…`;
}
const short = (name: string): string => shortName(name);

export function liveScoreProps(m: Pick<Match, 'format' | 'firstServer' | 'points' | 'myName' | 'opponentName'>): LiveScoreProps {
  const { state } = replay(m.format, m.firstServer, m.points);
  const sets = state.sets.map((s) => `${s.me}-${s.opp}`).join(' ') || '0-0';
  const g = gameDisplay(state, m.format);
  const ctx = state.winner ? null : pointContext(state, m.format, m.points.length);
  const setNo = Math.max(1, state.sets.length);
  const status = state.winner
    ? state.winner === 'me'
      ? 'Game, set and match'
      : 'Match over'
    : ctx?.matchPointFor
      ? 'Match point'
      : ctx?.setPointFor
        ? 'Set point'
        : ctx?.isBreakPoint
          ? 'Break point'
          : state.inTiebreak
            ? `Set ${setNo} · Tiebreak`
            : `Set ${setNo}`;
  return {
    me: short(m.myName || 'You'),
    opp: short(m.opponentName),
    sets,
    game: state.winner ? '—' : g.call === 'Deuce' ? 'Deuce' : `${g.me}-${g.opp}`,
    meServing: currentServer(state) === 'me',
    status,
  };
}
