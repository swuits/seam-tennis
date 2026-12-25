/**
 * Match statistics derived from the point log. Pure functions only.
 */
import { PointContext, replay } from './scoring';
import { Match, Point, PointOutcome, ServeResult, Side, otherSide } from './types';

export interface Ratio {
  made: number;
  total: number;
}

export const pct = (r: Ratio): number | null => (r.total === 0 ? null : r.made / r.total);

export const formatPct = (r: Ratio): string => {
  const p = pct(r);
  return p === null ? '—' : `${Math.round(p * 100)}%`;
};

export interface SideStats {
  pointsWon: number;
  aces: number;
  doubleFaults: number;
  winners: number;
  unforcedErrors: number;
  forcedErrors: number;
  firstServeIn: Ratio;
  firstServePointsWon: Ratio;
  secondServePointsWon: Ratio;
  servicePointsWon: Ratio;
  returnPointsWon: Ratio;
  breakPointsWon: Ratio;
  breakPointsSaved: Ratio;
  gamesWon: number;
  longestStreak: number;
}

export interface MatchStats {
  me: SideStats;
  opp: SideStats;
  totalPoints: number;
  longestRally: number;
  averageRally: number | null;
  /** Running point differential (me - opp) after each point, for the momentum chart. */
  momentum: number[];
  /** Duration in seconds based on point timestamps, if available. */
  durationSec: number | null;
  /** Seconds of actual play (sum of point durations), if available. */
  activePlaySec: number | null;
}

const ratio = (): Ratio => ({ made: 0, total: 0 });

const emptySide = (): SideStats => ({
  pointsWon: 0,
  aces: 0,
  doubleFaults: 0,
  winners: 0,
  unforcedErrors: 0,
  forcedErrors: 0,
  firstServeIn: ratio(),
  firstServePointsWon: ratio(),
  secondServePointsWon: ratio(),
  servicePointsWon: ratio(),
  returnPointsWon: ratio(),
  breakPointsWon: ratio(),
  breakPointsSaved: ratio(),
  gamesWon: 0,
  longestStreak: 0,
});

const add = (r: Ratio, made: boolean): Ratio => ({ made: r.made + (made ? 1 : 0), total: r.total + 1 });

/**
 * Below this share of tagged points, a player's 1st/2nd serve numbers are left out. In quick
 * scoring only second serves get tagged (by saying "fault"), so percentages worked out from the
 * tagged points alone would say "1st serve in: 0%".
 */
export const MIN_SERVE_TAGGED = 0.8;

/**
 * What we know about the serve on a point: the tag, or a double fault recorded as the outcome.
 * The auto-scorer writes "first" whenever it saw no fault, including when it saw no serve at all,
 * so on its points "first" means "don't know".
 */
export function serveOf(p: Point): ServeResult | undefined {
  if (p.outcome === 'doubleFault') return 'double';
  return p.auto && p.serve === 'first' ? undefined : p.serve;
}

/**
 * The outcome, if it can have happened: only the server hits aces and service winners, and only
 * the server double-faults (losing the point). Anything else is a slip while tagging, or a point
 * whose winner was corrected later; the point still counts, its label does not.
 */
export function validOutcome(p: Point, server: Side): PointOutcome | undefined {
  const serverWon = p.winner === server;
  if (p.outcome === 'ace' || p.outcome === 'serviceWinner') return serverWon ? p.outcome : undefined;
  if (p.outcome === 'doubleFault' || p.serve === 'double') return serverWon ? undefined : 'doubleFault';
  return p.outcome;
}

/** Share of each player's service points with a serve tag, and whether that is enough to use. */
export function serveTagging(match: Pick<Match, 'format' | 'firstServer' | 'points'>): { tagged: Record<Side, Ratio>; complete: Record<Side, boolean> } {
  return taggingOf(replay(match.format, match.firstServer, match.points).contexts, match.points);
}

function taggingOf(contexts: readonly PointContext[], points: readonly Point[]): { tagged: Record<Side, Ratio>; complete: Record<Side, boolean> } {
  const tagged = contexts.reduce<Record<Side, Ratio>>(
    (acc, ctx) => ({ ...acc, [ctx.server]: add(acc[ctx.server], serveOf(points[ctx.index]) !== undefined) }),
    { me: ratio(), opp: ratio() },
  );
  const enough = (r: Ratio): boolean => r.total > 0 && r.made / r.total >= MIN_SERVE_TAGGED;
  return { tagged, complete: { me: enough(tagged.me), opp: enough(tagged.opp) } };
}

/** Who committed the error / hit the shot that ended the point. */
function shotOwner(p: Point): Side {
  if (p.outcome === 'unforcedError' || p.outcome === 'forcedError' || p.outcome === 'doubleFault') {
    return otherSide(p.winner);
  }
  return p.winner;
}

function applyServe(stats: SideStats, p: Point, server: Side, tagsComplete: boolean): SideStats {
  const won = p.winner === server;
  const serve = serveOf(p);
  if (!serve || !tagsComplete) return { ...stats, servicePointsWon: add(stats.servicePointsWon, won) };
  const first = serve === 'first';
  return {
    ...stats,
    firstServeIn: add(stats.firstServeIn, first),
    firstServePointsWon: first ? add(stats.firstServePointsWon, won) : stats.firstServePointsWon,
    secondServePointsWon: first ? stats.secondServePointsWon : add(stats.secondServePointsWon, won),
    servicePointsWon: add(stats.servicePointsWon, won),
  };
}

function applyOutcome(stats: SideStats, p: Point): SideStats {
  switch (p.outcome) {
    case 'ace':
      return { ...stats, aces: stats.aces + 1 };
    case 'doubleFault':
      return { ...stats, doubleFaults: stats.doubleFaults + 1 };
    case 'winner':
    case 'serviceWinner':
      return { ...stats, winners: stats.winners + 1 };
    case 'unforcedError':
      return { ...stats, unforcedErrors: stats.unforcedErrors + 1 };
    case 'forcedError':
      return { ...stats, forcedErrors: stats.forcedErrors + 1 };
    default:
      return stats;
  }
}

function timing(points: readonly Point[]): { durationSec: number | null; activePlaySec: number | null } {
  const timed = points.filter((p) => p.startT !== undefined && p.endT !== undefined);
  if (timed.length === 0) return { durationSec: null, activePlaySec: null };
  const first = Math.min(...timed.map((p) => p.startT as number));
  const last = Math.max(...timed.map((p) => p.endT as number));
  // Only rallies the detector actually heard are real ball-in-play time; tap times are estimates.
  const heard = timed.filter((p) => p.autoDetected);
  const active = heard.reduce((s, p) => s + Math.max(0, (p.endT as number) - (p.startT as number)), 0);
  return { durationSec: last - first, activePlaySec: heard.length ? active : null };
}

export function computeStats(match: Pick<Match, 'format' | 'firstServer' | 'points'>): MatchStats {
  const { contexts, state } = replay(match.format, match.firstServer, match.points);
  const sides: Record<Side, SideStats> = { me: emptySide(), opp: emptySide() };
  const momentum: number[] = [];
  const streak: Record<Side, number> = { me: 0, opp: 0 };
  let diff = 0;

  const { complete } = taggingOf(contexts, match.points);
  // Points recorded after the match was won are not part of it.
  const played = contexts.map((ctx) => match.points[ctx.index]);

  contexts.forEach((ctx) => {
    const server = ctx.server;
    const raw = match.points[ctx.index];
    const p: Point = { ...raw, outcome: validOutcome(raw, server) };
    const receiver = otherSide(server);
    const winnerSide = p.winner;

    sides[server] = applyServe(sides[server], raw, server, complete[server]);
    sides[receiver] = { ...sides[receiver], returnPointsWon: add(sides[receiver].returnPointsWon, winnerSide === receiver) };
    if (ctx.isBreakPoint) {
      sides[receiver] = { ...sides[receiver], breakPointsWon: add(sides[receiver].breakPointsWon, winnerSide === receiver) };
      sides[server] = { ...sides[server], breakPointsSaved: add(sides[server].breakPointsSaved, winnerSide === server) };
    }
    const owner = shotOwner(p);
    sides[owner] = applyOutcome(sides[owner], p);
    sides[winnerSide] = { ...sides[winnerSide], pointsWon: sides[winnerSide].pointsWon + 1 };

    streak[winnerSide] += 1;
    streak[otherSide(winnerSide)] = 0;
    sides[winnerSide] = {
      ...sides[winnerSide],
      longestStreak: Math.max(sides[winnerSide].longestStreak, streak[winnerSide]),
    };
    diff += winnerSide === 'me' ? 1 : -1;
    momentum.push(diff);
  });

  const gamesWon = (side: Side): number =>
    state.sets.reduce((sum, s) => sum + (s.isMatchTiebreak ? 0 : s[side]), 0);
  sides.me = { ...sides.me, gamesWon: gamesWon('me') };
  sides.opp = { ...sides.opp, gamesWon: gamesWon('opp') };

  const rallies = played.map((p) => p.rallyLength).filter((n): n is number => typeof n === 'number');
  return {
    me: sides.me,
    opp: sides.opp,
    totalPoints: contexts.length,
    longestRally: rallies.length ? Math.max(...rallies) : 0,
    averageRally: rallies.length ? rallies.reduce((a, b) => a + b, 0) / rallies.length : null,
    momentum,
    ...timing(played),
  };
}

export interface HeadToHead {
  played: number;
  wins: number;
  losses: number;
  setsWon: number;
  setsLost: number;
  lastPlayed?: string;
}

export function headToHead(matches: readonly Match[]): HeadToHead {
  return matches.reduce<HeadToHead>(
    (acc, m) => {
      const { state } = replay(m.format, m.firstServer, m.points);
      if (!state.winner) return acc;
      const last = !acc.lastPlayed || m.createdAt > acc.lastPlayed ? m.createdAt : acc.lastPlayed;
      return {
        played: acc.played + 1,
        wins: acc.wins + (state.winner === 'me' ? 1 : 0),
        losses: acc.losses + (state.winner === 'opp' ? 1 : 0),
        setsWon: acc.setsWon + state.setsWon.me,
        setsLost: acc.setsLost + state.setsWon.opp,
        lastPlayed: last,
      };
    },
    { played: 0, wins: 0, losses: 0, setsWon: 0, setsLost: 0 },
  );
}
