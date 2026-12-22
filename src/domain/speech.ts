/**
 * Umpire-style spoken score calls ("Thirty fifteen", "Deuce", "Game, Alex").
 * The server's score is always called first, as an umpire would.
 */
import { MatchFormat, Side, otherSide } from './types';
import { ScoreState, currentServer, setLabel } from './scoring';

const WORDS = ['love', 'fifteen', 'thirty', 'forty'];

export interface Names {
  me: string;
  opp: string;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function gameCall(state: ScoreState, format: MatchFormat, names: Names): string {
  const server = currentServer(state);
  const receiver = otherSide(server);
  const s = state.game[server];
  const r = state.game[receiver];
  if (state.inTiebreak) {
    if (s === r) return `${s} all`;
    const leader: Side = s > r ? server : receiver;
    return `${Math.max(s, r)} ${Math.min(s, r)}, ${names[leader]}`;
  }
  if (s >= 3 && r >= 3) {
    if (s === r) return format.noAd ? 'Deuce, deciding point' : 'Deuce';
    return `Advantage ${names[s > r ? server : receiver]}`;
  }
  if (s === r) return `${cap(WORDS[s])} all`;
  return `${cap(WORDS[s])} ${WORDS[r]}`;
}

function setsCall(state: ScoreState, names: Names): string {
  const done = state.sets.filter((s) => s.winner);
  return done.map((s) => setLabel(s)).join(', ') || `${names.me} versus ${names.opp}`;
}

/** What an umpire would say right after the most recent point. */
export function scoreCall(state: ScoreState, format: MatchFormat, names: Names): string {
  const who = state.lastEventWinner ? names[state.lastEventWinner] : '';
  switch (state.lastEvent) {
    case 'start':
      return `${names[state.server]} to serve. Love all.`;
    case 'match':
      return `Game, set and match, ${who}. ${setsCall(state, names)}.`;
    case 'set': {
      const last = state.sets[state.sets.length - 2];
      return `Set, ${who}. ${last ? setLabel(last) : ''}.`.replace(' .', '.');
    }
    case 'game': {
      const set = state.sets[state.sets.length - 1];
      const lead = set.me === set.opp ? `${set.me} all` : `${Math.max(set.me, set.opp)} ${Math.min(set.me, set.opp)}, ${names[set.me > set.opp ? 'me' : 'opp']}`;
      const ends = state.changeEnds ? ' Change ends.' : '';
      const tb = state.inTiebreak ? ' Tiebreak.' : '';
      return `Game, ${who}. ${lead}.${tb}${ends}`;
    }
    default: {
      const ends = state.changeEnds ? ' Change ends.' : '';
      return `${gameCall(state, format, names)}.${ends}`;
    }
  }
}
