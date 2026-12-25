/**
 * The raw counts behind every takeaway and trend, from one match. Everything is a plain count, so
 * evidence from several matches is simply added up: one match rarely proves anything, ten do.
 */
import { REVIEW_BELOW } from '../autoscore';
import { computeClutch, PressureSplit } from '../clutch';
import { initialState, replay } from '../scoring';
import { Ratio, serveOf, serveTagging, validOutcome } from '../stats';
import { Match, Point, Side, otherSide } from '../types';
import { HALF_DOUBLES, HALF_LENGTH, HALF_SINGLES } from '../vision';
import { sumRatios } from './confidence';
import { deepShare, isReceiversChoice, MatchShots, PlayerShot, ServeDirection } from './shots';

export type Court = 'deuce' | 'ad';
/** Which side a point was served from; "either" is a no-ad deciding point, where the receiver picks. */
export type ServedFrom = Court | 'either';

/** How a player lost points. "error" is a miss seen on video, where nobody judged forced or unforced. */
export interface LostPoints {
  doubleFault: number;
  unforced: number;
  forced: number;
  error: number;
  /** The other player's winners, aces and service winners. */
  beaten: number;
  /** Not recorded how. */
  unknown: number;
}

export interface SideEvidence {
  firstIn: Record<ServedFrom, Ratio>;
  serveWon: Record<ServedFrom, Ratio>;
  firstWon: Ratio;
  secondWon: Ratio;
  /** Second serves that landed in, of all second serves. */
  secondIn: Ratio;
  returnWon: Ratio;
  breakWon: Ratio;
  breakSaved: Ratio;
  /** Points won by rally length: 1–4 shots, 5–8, 9 or more. */
  rally: Record<RallyBucket, Ratio>;
  /** Points won in the first and second half of the match. */
  early: Ratio;
  late: Ratio;
  lost: LostPoints;
  /** Unforced errors, of points lost; empty unless nearly every lost point says how. */
  unforcedShare: Ratio;
  /** Rally balls landing past halfway between service line and baseline, of rally balls that landed in. */
  deep: Ratio;
  /** Rally balls that missed: long, of long + wide. */
  missedLong: Ratio;
  serveDirection: Record<Court, Record<ServeDirection, number>>;
}

export type RallyBucket = 'short' | 'medium' | 'long';
export const RALLY_LABEL: Record<RallyBucket, string> = { short: '1–4 shots', medium: '5–8 shots', long: '9+ shots' };

export interface Evidence {
  matches: number;
  points: number;
  /** Points whose winner Seam guessed and nobody has checked. */
  unsure: number;
  /** Points whose rally length was estimated from sound or video, not counted by a person. */
  rallyEstimated: number;
  me: SideEvidence;
  opp: SideEvidence;
  pressure: PressureSplit;
}

/** Above this share of unchecked guesses, the score itself is in doubt, and so is everything built on it. */
export const MAX_UNSURE_SHARE = 0.25;
export const isReliable = (e: Pick<Evidence, 'points' | 'unsure'>): boolean => e.points > 0 && e.unsure / e.points <= MAX_UNSURE_SHARE;

/** Points a match needs before its two halves are compared. */
const MIN_FOR_HALVES = 40;
/** Share of lost points that must say how they were lost before unforced errors are compared. */
const MIN_LOST_TAGGED = 0.8;

const none = (): Ratio => ({ made: 0, total: 0 });
const add = (r: Ratio, made: boolean): Ratio => ({ made: r.made + (made ? 1 : 0), total: r.total + 1 });
const directions = (): Record<ServeDirection, number> => ({ wide: 0, body: 0, T: 0 });

export const emptySideEvidence = (): SideEvidence => ({
  firstIn: { deuce: none(), ad: none(), either: none() },
  serveWon: { deuce: none(), ad: none(), either: none() },
  firstWon: none(),
  secondWon: none(),
  secondIn: none(),
  returnWon: none(),
  breakWon: none(),
  breakSaved: none(),
  rally: { short: none(), medium: none(), long: none() },
  early: none(),
  late: none(),
  lost: { doubleFault: 0, unforced: 0, forced: 0, error: 0, beaten: 0, unknown: 0 },
  unforcedShare: none(),
  deep: none(),
  missedLong: none(),
  serveDirection: { deuce: directions(), ad: directions() },
});

export const rallyBucket = (n: number): RallyBucket => (n <= 4 ? 'short' : n <= 8 ? 'medium' : 'long');

function lostHow(p: Point, server: Side): keyof LostPoints {
  switch (validOutcome(p, server)) {
    case 'doubleFault':
      return 'doubleFault';
    case 'unforcedError':
      return 'unforced';
    case 'forcedError':
      return 'forced';
    case 'ace':
    case 'serviceWinner':
    case 'winner':
      return 'beaten';
    default:
      return p.auto?.method === 'out' || p.auto?.method === 'net' ? 'error' : 'unknown';
  }
}

function addShots(side: SideEvidence, shots: readonly PlayerShot[], doubles: boolean): SideEvidence {
  const halfWidth = doubles ? HALF_DOUBLES : HALF_SINGLES;
  const missed = shots.filter((s) => s.kind === 'rally' && s.call.call === 'out');
  const long = missed.filter((s) => s.depthM - HALF_LENGTH > Math.abs(s.acrossM) - halfWidth).length;
  const count = (court: Court): Record<ServeDirection, number> =>
    shots.reduce((acc, s) => (s.court === court && s.direction ? { ...acc, [s.direction]: acc[s.direction] + 1 } : acc), directions());
  return {
    ...side,
    deep: deepShare(shots),
    missedLong: { made: long, total: missed.length },
    serveDirection: { deuce: count('deuce'), ad: count('ad') },
  };
}

function withUnforcedShare(s: SideEvidence): SideEvidence {
  const total = Object.values(s.lost).reduce((a, b) => a + b, 0);
  const judged = total - s.lost.unknown - s.lost.error;
  return total > 0 && judged / total >= MIN_LOST_TAGGED ? { ...s, unforcedShare: { made: s.lost.unforced, total: judged } } : s;
}

export function matchEvidence(match: Pick<Match, 'format' | 'firstServer' | 'points'> & Partial<Pick<Match, 'kind'>>, video?: Pick<MatchShots, 'shots' | 'rallyLengths'> | null): Evidence {
  const { contexts, history } = replay(match.format, match.firstServer, match.points);
  const { complete } = serveTagging(match);
  let sides: Record<Side, SideEvidence> = { me: emptySideEvidence(), opp: emptySideEvidence() };
  let rallyEstimated = 0;
  const update = (side: Side, fn: (s: SideEvidence) => SideEvidence): void => {
    sides = { ...sides, [side]: fn(sides[side]) };
  };

  contexts.forEach((ctx, i) => {
    const p = match.points[ctx.index];
    const { server } = ctx;
    const receiver = otherSide(server);
    const loser = otherSide(p.winner);
    const held = p.winner === server;
    const before = i === 0 ? initialState(match.format, match.firstServer) : history[i - 1];
    const parity: Court = (before.game.me + before.game.opp) % 2 === 0 ? 'deuce' : 'ad';
    const court: ServedFrom = isReceiversChoice(before, match.format.noAd) ? 'either' : parity;
    const serve = validOutcome(p, server) === 'doubleFault' ? 'double' : serveOf(p);

    update(server, (s) => {
      const base = {
        ...s,
        serveWon: { ...s.serveWon, [court]: add(s.serveWon[court], held) },
        breakSaved: ctx.isBreakPoint ? add(s.breakSaved, held) : s.breakSaved,
      };
      if (!complete[server] || !serve) return base;
      const first = serve === 'first';
      return {
        ...base,
        firstIn: { ...s.firstIn, [court]: add(s.firstIn[court], first) },
        firstWon: first ? add(s.firstWon, held) : s.firstWon,
        secondWon: first ? s.secondWon : add(s.secondWon, held),
        secondIn: first ? s.secondIn : add(s.secondIn, serve === 'second'),
      };
    });
    update(receiver, (s) => ({
      ...s,
      returnWon: add(s.returnWon, !held),
      breakWon: ctx.isBreakPoint ? add(s.breakWon, !held) : s.breakWon,
    }));

    const how = lostHow(p, server);
    update(loser, (s) => ({ ...s, lost: { ...s.lost, [how]: s.lost[how] + 1 } }));

    if (p.rallyLength ? p.autoDetected : video?.rallyLengths[ctx.index]) rallyEstimated += 1;
    const length = p.rallyLength ?? video?.rallyLengths[ctx.index];
    const half = contexts.length < MIN_FOR_HALVES ? null : i < contexts.length / 2 ? 'early' : 'late';
    (['me', 'opp'] as const).forEach((side) =>
      update(side, (s) => {
        const won = p.winner === side;
        const bucket = length ? rallyBucket(length) : null;
        return {
          ...s,
          rally: bucket ? { ...s.rally, [bucket]: add(s.rally[bucket], won) } : s.rally,
          ...(half ? { [half]: add(s[half], won) } : {}),
        };
      }),
    );
  });

  const finish = (side: Side): SideEvidence => withUnforcedShare(addShots(sides[side], (video?.shots ?? []).filter((s) => s.by === side), match.kind === 'doubles'));
  return {
    matches: 1,
    points: contexts.length,
    unsure: contexts.filter((c) => (match.points[c.index].auto?.confidence ?? 1) < REVIEW_BELOW).length,
    rallyEstimated,
    me: finish('me'),
    opp: finish('opp'),
    pressure: computeClutch(match).split,
  };
}

/** Adds up any nested structure of numbers with the same shape. */
function addDeep<T>(a: T, b: T): T {
  if (typeof a === 'number') return ((a as number) + (b as unknown as number)) as unknown as T;
  return Object.fromEntries(Object.entries(a as object).map(([k, v]) => [k, addDeep(v, (b as Record<string, unknown>)[k])])) as T;
}

export const sumEvidence = (all: readonly Evidence[]): Evidence | null => (all.length ? all.reduce((a, b) => addDeep(a, b)) : null);

export const allCourts = (r: Record<ServedFrom, Ratio>): Ratio => sumRatios([r.deuce, r.ad, r.either]);
