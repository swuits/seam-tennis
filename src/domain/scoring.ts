/**
 * Tennis scoring engine.
 *
 * The match is event-sourced: the score is never stored, it is always derived by
 * replaying the list of points through `applyPoint`. That makes undo, editing any
 * past point and fixing a wrong call trivially safe.
 */
import { MatchFormat, Point, Side, otherSide } from './types';

export interface Pair {
  me: number;
  opp: number;
}

export interface SetScore extends Pair {
  tiebreak?: Pair;
  isMatchTiebreak?: boolean;
  winner?: Side;
}

export type ScoreEvent = 'start' | 'point' | 'game' | 'set' | 'match';

export interface ScoreState {
  sets: SetScore[];
  /** Points in the current game, or in the current tiebreak (see `sets[last].tiebreak`). */
  game: Pair;
  inTiebreak: boolean;
  /** Server of the current game (or of the next tiebreak point). */
  server: Side;
  /** Who served the first point of the current tiebreak. */
  tiebreakFirstServer?: Side;
  setsWon: Pair;
  winner?: Side;
  lastEvent: ScoreEvent;
  lastEventWinner?: Side;
  /** Players should change ends now (after the last point). */
  changeEnds: boolean;
}

const ZERO: Pair = { me: 0, opp: 0 };

const inc = (pair: Pair, side: Side): Pair => ({ ...pair, [side]: pair[side] + 1 });

export const setsToWin = (format: MatchFormat): number => Math.ceil(format.bestOf / 2);

const isFinalSet = (format: MatchFormat, setIndex: number): boolean => setIndex === format.bestOf - 1;

const startsAsMatchTiebreak = (format: MatchFormat, setIndex: number): boolean =>
  format.bestOf > 1 && format.finalSet === 'matchTiebreak' && isFinalSet(format, setIndex);

export function initialState(format: MatchFormat, firstServer: Side): ScoreState {
  const mtb = startsAsMatchTiebreak(format, 0);
  return {
    sets: [mtb ? { ...ZERO, tiebreak: { ...ZERO }, isMatchTiebreak: true } : { ...ZERO }],
    game: { ...ZERO },
    inTiebreak: mtb,
    server: firstServer,
    tiebreakFirstServer: mtb ? firstServer : undefined,
    setsWon: { ...ZERO },
    lastEvent: 'start',
    changeEnds: false,
  };
}

/** Server of the next point, taking tiebreak rotation into account. */
export function currentServer(state: ScoreState): Side {
  if (!state.inTiebreak || !state.tiebreakFirstServer) return state.server;
  const n = state.game.me + state.game.opp;
  if (n === 0) return state.tiebreakFirstServer;
  return Math.floor((n - 1) / 2) % 2 === 0 ? otherSide(state.tiebreakFirstServer) : state.tiebreakFirstServer;
}

function gameWon(game: Pair, side: Side, noAd: boolean): boolean {
  const mine = game[side];
  const theirs = game[otherSide(side)];
  if (mine < 4) return false;
  return noAd || mine - theirs >= 2;
}

function tiebreakWon(tb: Pair, side: Side, target: number): boolean {
  return tb[side] >= target && tb[side] - tb[otherSide(side)] >= 2;
}

function replaceLast<T>(items: T[], item: T): T[] {
  return [...items.slice(0, -1), item];
}

/** Close the current set for `side` and open the next one (or finish the match). */
function finishSet(
  state: ScoreState,
  format: MatchFormat,
  set: SetScore,
  side: Side,
  nextServer: Side,
): ScoreState {
  const closed: SetScore = { ...set, winner: side };
  const setsWon = inc(state.setsWon, side);
  const sets = replaceLast(state.sets, closed);
  const totalGames = closed.me + closed.opp;
  const base = {
    ...state,
    sets,
    setsWon,
    game: { ...ZERO },
    lastEventWinner: side,
    changeEnds: totalGames % 2 === 1,
  };
  if (setsWon[side] >= setsToWin(format)) {
    return { ...base, inTiebreak: false, winner: side, lastEvent: 'match', server: nextServer };
  }
  const nextIndex = sets.length;
  const mtb = startsAsMatchTiebreak(format, nextIndex);
  return {
    ...base,
    sets: [...sets, mtb ? { ...ZERO, tiebreak: { ...ZERO }, isMatchTiebreak: true } : { ...ZERO }],
    inTiebreak: mtb,
    tiebreakFirstServer: mtb ? nextServer : undefined,
    server: nextServer,
    lastEvent: 'set',
  };
}

function applyTiebreakPoint(state: ScoreState, format: MatchFormat, side: Side): ScoreState {
  const set = state.sets[state.sets.length - 1];
  const tb = inc(set.tiebreak ?? ZERO, side);
  const target = set.isMatchTiebreak ? format.matchTiebreakPoints : format.tiebreakPoints;
  const firstServer = state.tiebreakFirstServer ?? state.server;
  if (tiebreakWon(tb, side, target)) {
    const won: SetScore = set.isMatchTiebreak
      ? { ...set, tiebreak: tb, [side]: 1 }
      : { ...set, tiebreak: tb, [side]: set[side] + 1 };
    // The player who received first in the tiebreak serves first in the next set.
    return finishSet({ ...state, tiebreakFirstServer: undefined }, format, won, side, otherSide(firstServer));
  }
  const played = tb.me + tb.opp;
  return {
    ...state,
    sets: replaceLast(state.sets, { ...set, tiebreak: tb }),
    game: tb,
    lastEvent: 'point',
    lastEventWinner: side,
    changeEnds: played % 6 === 0,
  };
}

function applyGamePoint(state: ScoreState, format: MatchFormat, side: Side): ScoreState {
  const game = inc(state.game, side);
  if (!gameWon(game, side, format.noAd)) {
    return { ...state, game, lastEvent: 'point', lastEventWinner: side, changeEnds: false };
  }
  const set = state.sets[state.sets.length - 1];
  const games = inc(set, side) as SetScore;
  const nextServer = otherSide(state.server);
  const setIndex = state.sets.length - 1;
  const g = format.gamesPerSet;
  if (games[side] >= g && games[side] - games[otherSide(side)] >= 2) {
    return finishSet(state, format, games, side, nextServer);
  }
  const advantageSet = isFinalSet(format, setIndex) && format.finalSet === 'advantage';
  if (games.me === g && games.opp === g && !advantageSet) {
    return {
      ...state,
      sets: replaceLast(state.sets, { ...games, tiebreak: { ...ZERO } }),
      game: { ...ZERO },
      inTiebreak: true,
      tiebreakFirstServer: nextServer,
      server: nextServer,
      lastEvent: 'game',
      lastEventWinner: side,
      changeEnds: (games.me + games.opp) % 2 === 1,
    };
  }
  return {
    ...state,
    sets: replaceLast(state.sets, games),
    game: { ...ZERO },
    server: nextServer,
    lastEvent: 'game',
    lastEventWinner: side,
    changeEnds: (games.me + games.opp) % 2 === 1,
  };
}

/** Pure transition: returns a new state with `side` winning the next point. */
export function applyPoint(state: ScoreState, format: MatchFormat, side: Side): ScoreState {
  if (state.winner) return state;
  return state.inTiebreak ? applyTiebreakPoint(state, format, side) : applyGamePoint(state, format, side);
}

export interface PointContext {
  index: number;
  server: Side;
  setIndex: number;
  inTiebreak: boolean;
  /** The receiver wins the game if they win this point. */
  isBreakPoint: boolean;
  /** Side that would win the set by winning this point, if any. */
  setPointFor?: Side;
  /** Side that would win the match by winning this point, if any. */
  matchPointFor?: Side;
  /** Score line before the point, e.g. "6-4 3-2 30-15". */
  scoreBefore: string;
  /** Event this point produced. */
  event: ScoreEvent;
}

const decisive = (state: ScoreState, format: MatchFormat, side: Side): ScoreEvent =>
  applyPoint(state, format, side).lastEvent;

export function pointContext(state: ScoreState, format: MatchFormat, index: number): Omit<PointContext, 'event'> {
  const server = currentServer(state);
  const receiver = otherSide(server);
  const forMe = decisive(state, format, 'me');
  const forOpp = decisive(state, format, 'opp');
  const setFor = (e: ScoreEvent): boolean => e === 'set' || e === 'match';
  const receiverEvent = receiver === 'me' ? forMe : forOpp;
  return {
    index,
    server,
    setIndex: state.sets.length - 1,
    inTiebreak: state.inTiebreak,
    isBreakPoint: !state.inTiebreak && receiverEvent !== 'point',
    setPointFor: setFor(forMe) ? 'me' : setFor(forOpp) ? 'opp' : undefined,
    matchPointFor: forMe === 'match' ? 'me' : forOpp === 'match' ? 'opp' : undefined,
    scoreBefore: scoreLine(state),
  };
}

export interface ReplayResult {
  state: ScoreState;
  contexts: PointContext[];
  /** State after each point (index-aligned with the points array). */
  history: ScoreState[];
}

export function replay(format: MatchFormat, firstServer: Side, points: readonly Point[]): ReplayResult {
  let state = initialState(format, firstServer);
  const contexts: PointContext[] = [];
  const history: ScoreState[] = [];
  points.forEach((p, i) => {
    if (state.winner) return;
    const ctx = pointContext(state, format, i);
    state = applyPoint(state, format, p.winner);
    contexts.push({ ...ctx, event: state.lastEvent });
    history.push(state);
  });
  return { state, contexts, history };
}

const POINT_LABELS = ['0', '15', '30', '40'];

export interface GameDisplay {
  me: string;
  opp: string;
  /** Spoken-style call: "Deuce", "Ad in", ... or empty. */
  call: string;
}

export function gameDisplay(state: ScoreState, format: MatchFormat): GameDisplay {
  const { me, opp } = state.game;
  if (state.inTiebreak) return { me: String(me), opp: String(opp), call: '' };
  if (me >= 3 && opp >= 3) {
    if (me === opp) return { me: '40', opp: '40', call: format.noAd ? 'Deciding point' : 'Deuce' };
    return me > opp ? { me: 'Ad', opp: '40', call: 'Advantage' } : { me: '40', opp: 'Ad', call: 'Advantage' };
  }
  return { me: POINT_LABELS[Math.min(me, 3)], opp: POINT_LABELS[Math.min(opp, 3)], call: '' };
}

export function setLabel(set: SetScore): string {
  if (set.isMatchTiebreak) return `[${set.tiebreak?.me ?? 0}-${set.tiebreak?.opp ?? 0}]`;
  const base = `${set.me}-${set.opp}`;
  if (set.winner && set.tiebreak) {
    const loserPoints = Math.min(set.tiebreak.me, set.tiebreak.opp);
    return `${base}(${loserPoints})`;
  }
  return base;
}

/** Compact score line, e.g. "6-4 3-2 30-15" or "7-6(5) 2-2". */
export function scoreLine(state: ScoreState, format?: MatchFormat): string {
  const sets = state.sets
    .filter((s) => s.winner || s.me + s.opp > 0 || s.isMatchTiebreak)
    .map((s) => (s.winner ? setLabel(s) : s.isMatchTiebreak ? setLabel(s) : `${s.me}-${s.opp}`));
  if (state.winner) return sets.join(' ');
  const g = state.game;
  if (g.me + g.opp === 0) return sets.join(' ') || '0-0';
  if (state.inTiebreak) {
    const last = state.sets[state.sets.length - 1];
    return last.isMatchTiebreak ? sets.join(' ') : `${sets.join(' ')} (${g.me}-${g.opp})`;
  }
  const d = gameDisplay(state, format ?? { noAd: false } as MatchFormat);
  return `${sets.join(' ')} ${d.me}-${d.opp}`.trim();
}
