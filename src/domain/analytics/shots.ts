/**
 * Who hit what, where: turns Seam Vision's anonymous bounces into each player's shots.
 *
 * Vision reports bounces and strikes for "near" and "far" ends. Players swap ends, bounces get
 * missed and sounds get mistaken for strikes, so this module is deliberately strict. It would
 * rather show fewer shots than wrong ones:
 *
 *   1. Ends. Every serve that lands in the box it was aimed at is a vote for which end that
 *      server was at. Votes from the whole match (allowing for change of ends) decide where each
 *      player started. Without a clear majority, no shot is given to a player.
 *   2. Shots. A bounce belongs to the player at the other end. Second bounces, balls near the net
 *      (which could be either player's) and landings far off the court are dropped.
 *   3. Speeds. Kept only when the distance and speed are possible for that kind of shot.
 *
 * Directions are from the hitter's point of view: `depthM` is metres past the net, `acrossM` is
 * metres to the hitter's right of the centre line.
 */
import { cleanShots, End, halfOf, otherEnd } from '../autoscore';
import { currentServer, initialState, replay, ScoreState } from '../scoring';
import { Match, Side, otherSide } from '../types';
import { Ratio } from '../stats';
import { median } from './confidence';
import { HALF_DOUBLES, HALF_LENGTH, HALF_SINGLES, LineCall, rallyCall, serveCall, SERVICE_FROM_NET, VisionBounce, VisionResult } from '../vision';

export type ServeDirection = 'wide' | 'body' | 'T';
export type DepthZone = 'short' | 'middle' | 'deep';

export interface PlayerShot {
  pointIndex: number;
  t: number;
  by: Side;
  kind: 'serve' | 'rally';
  /** Serves only: which box it was aimed at. */
  court?: 'deuce' | 'ad';
  /** Serves that landed in: where in the box. */
  direction?: ServeDirection;
  depthM: number;
  acrossM: number;
  call: LineCall;
  /** Average speed from the racket to the bounce. A radar gun, which reads the speed off the racket, shows about 20% more. */
  kmh: number | null;
}

export interface ShotQuality {
  /** Points with a time in the video. */
  pointsTimed: number;
  /** Points where at least one shot could be given to a player. */
  pointsSeen: number;
  /** Bounces used, of all the bounces in those points. */
  used: number;
  bounces: number;
  /** Serves that agree / disagree with the ends Seam settled on. */
  endVotes: { agree: number; disagree: number };
  /** Which player is at which end is clear enough to give shots to players. */
  endsKnown: boolean;
}

export interface MatchShots {
  shots: PlayerShot[];
  /** Shots hit in each point, by point index, where the strikes tell a consistent story. */
  rallyLengths: Record<number, number>;
  quality: ShotQuality;
}

type MatchInput = Pick<Match, 'format' | 'firstServer' | 'points' | 'kind'>;
type VisionInput = Pick<VisionResult, 'bounces' | 'shots'>;

/** Slack around a point's times when collecting its bounces, seconds. */
const WINDOW_PAD = 0.5;
/** A serve may miss the box by this much and still be recognisable as a serve, metres. */
const SERVE_MISS_M = 1.5;
/** A ball in the box this soon after the point's start is taken as the serve, whatever junk came before it. */
const SERVE_WITHIN = 4;
/** Later than that, a serve comes after a pause this long; anything quicker is a rally ball. */
const SECOND_SERVE_GAP = 2.5;
/** Two bounces on the same half this close together are one ball bouncing twice. */
const SAME_BALL_SEC = 1.5;
/** Closer to the net than this, a bounce could be the other player's ball off the net. */
const NET_ZONE_M = 1.5;
/** Rally balls further out than this were not shots (or not where Vision thinks). */
const MAX_OUT_M = 3;
/** Serves needed to settle the ends, and the share that must agree. */
const MIN_END_LEAD = 3;
const MIN_END_SHARE = 0.75;

const POSSIBLE = {
  // From a step behind the baseline to somewhere in the box, any angle.
  serve: { minM: 15, maxM: 22, minKmh: 60, maxKmh: 215 },
  rally: { minM: 6, maxM: 30, minKmh: 30, maxKmh: 165 },
} as const;

const depthOf = (b: VisionBounce): number => Math.abs(b.court[1]);

/**
 * Could this be a ball landing on this court? On a phone recording about a third of "bounces" are
 * not: the ball toss, a ball in the air (which maps to somewhere far off court) or the next court.
 */
const isOnCourt = (b: VisionBounce): boolean =>
  depthOf(b) >= NET_ZONE_M && depthOf(b) <= HALF_LENGTH + MAX_OUT_M && Math.abs(b.court[0]) <= HALF_DOUBLES + MAX_OUT_M;

/** The line call for a serve; with the side unknown, for whichever box suits the bounce better. */
function boxCall(b: VisionBounce, server: End, deuce: boolean | null): LineCall {
  const into = (d: boolean): LineCall => serveCall(b.court[0], b.court[1], server === 'near', d);
  if (deuce !== null) return into(deuce);
  const [a, c] = [into(true), into(false)];
  return a.marginM >= c.marginM ? a : c;
}

/** The bounce, seen as a serve from `server`'s end; null when it is nowhere near that box. */
function asServe(b: VisionBounce, server: End, deuce: boolean | null): LineCall | null {
  if (halfOf(b) === server) return null;
  const call = boxCall(b, server, deuce);
  return call.marginM >= -SERVE_MISS_M ? call : null;
}

/** No-ad deciding point: the receiver chooses which side to receive on. */
export const isReceiversChoice = (s: Pick<ScoreState, 'game' | 'inTiebreak'>, noAd: boolean): boolean => noAd && !s.inTiebreak && s.game.me === 3 && s.game.opp === 3;

interface PointFrame {
  index: number;
  server: Side;
  /** Null on a no-ad deciding point: the receiver picks the side, so it could be either box. */
  deuce: boolean | null;
  /** Players have swapped ends an odd number of times since the start. */
  swapped: boolean;
  /** Every bounce Vision saw in the point, and the ones that could be real. */
  seen: number;
  bounces: VisionBounce[];
  startT: number;
  shots: { t: number; side: End | null }[];
  endT: number;
}

function framesOf(match: MatchInput, vision: VisionInput): PointFrame[] {
  const { history } = replay(match.format, match.firstServer, match.points);
  const bounces = [...vision.bounces].sort((a, b) => a.t - b.t);
  const strikes = [...(vision.shots ?? [])].sort((a, b) => a.t - b.t);
  let swapped = false;
  let from = -Infinity; // each bounce belongs to one point only
  const frames: PointFrame[] = [];
  history.forEach((after, i) => {
    const before: ScoreState = i === 0 ? initialState(match.format, match.firstServer) : history[i - 1];
    const p = match.points[i];
    if (p.startT !== undefined && p.endT !== undefined) {
      const start = Math.max(from, p.startT - WINDOW_PAD);
      const end = p.endT + WINDOW_PAD;
      const inside = <T extends { t: number }>(xs: readonly T[]): T[] => xs.filter((x) => x.t > start && x.t <= end);
      frames.push({
        index: i,
        server: currentServer(before),
        deuce: isReceiversChoice(before, match.format.noAd) ? null : (before.game.me + before.game.opp) % 2 === 0,
        swapped,
        seen: inside(bounces).length,
        bounces: inside(bounces).filter(isOnCourt),
        startT: p.startT,
        shots: inside(strikes),
        endT: end,
      });
      from = Math.max(from, end);
    }
    if (after.changeEnds) swapped = !swapped;
  });
  return frames;
}

/**
 * Could this bounce be a serve, by its timing? Either it is early in the point, or nothing landed
 * for a while before it: a second serve, or a first one after a long wait.
 */
function isServeTime(f: PointFrame, b: VisionBounce): boolean {
  return b.t <= f.startT + SERVE_WITHIN || !f.bounces.some((x) => x.t < b.t && b.t - x.t < SECOND_SERVE_GAP);
}

/** The end `me` started at, by majority of the serves that landed in the right box. */
export function voteEnds(frames: readonly PointFrame[]): { myStart: End; agree: number; disagree: number; known: boolean } {
  const votes: Record<End, number> = { near: 0, far: 0 };
  // When this point's serve would have landed, had the server been at that end.
  const serveAt = (f: PointFrame, server: End): number =>
    f.bounces.find((b) => halfOf(b) !== server && boxCall(b, server, f.deuce).marginM >= 0 && isServeTime(f, b))?.t ?? Infinity;
  frames.forEach((f) => {
    const [near, far] = [serveAt(f, 'near'), serveAt(f, 'far')];
    if (near === far) return;
    // The two boxes are diagonal, so junk seldom fits the other end's box; if it does, the serve came first.
    const server: End = near < far ? 'near' : 'far';
    const myEnd = f.server === 'me' ? server : otherEnd(server);
    votes[f.swapped ? otherEnd(myEnd) : myEnd] += 1;
  });
  const myStart: End = votes.near >= votes.far ? 'near' : 'far';
  const agree = votes[myStart];
  const disagree = votes[otherEnd(myStart)];
  return { myStart, agree, disagree, known: agree - disagree >= MIN_END_LEAD && agree / (agree + disagree) >= MIN_END_SHARE };
}

function speedOf(b: VisionBounce, kind: keyof typeof POSSIBLE): number | null {
  if (!b.speed) return null;
  const { minM, maxM, minKmh, maxKmh } = POSSIBLE[kind];
  const { kmh, distanceM } = b.speed;
  return distanceM >= minM && distanceM <= maxM && kmh >= minKmh && kmh <= maxKmh ? kmh : null;
}

/** Thirds of the service box, from the centre line out. */
function serveDirection(acrossM: number): ServeDirection {
  const fromCentre = Math.abs(acrossM) / HALF_SINGLES;
  return fromCentre < 1 / 3 ? 'T' : fromCentre < 2 / 3 ? 'body' : 'wide';
}

/** Depth of a ball that landed in: inside the service line, or which half of the back court. */
export function depthZone(depthM: number): DepthZone {
  if (depthM <= SERVICE_FROM_NET) return 'short';
  return depthM <= (SERVICE_FROM_NET + HALF_LENGTH) / 2 ? 'middle' : 'deep';
}

function shotsInPoint(f: PointFrame, serverEnd: End, doubles: boolean): PlayerShot[] {
  const out: PlayerShot[] = [];
  const base = (b: VisionBounce, by: Side, hitter: End) => ({
    pointIndex: f.index,
    t: b.t,
    by,
    depthM: depthOf(b),
    acrossM: (hitter === 'near' ? 1 : -1) * b.court[0],
  });
  let last: VisionBounce | undefined;
  let served = false;
  let faultAt: number | null = null;
  let rallying = false;
  f.bounces.forEach((b) => {
    const secondBounce = last !== undefined && halfOf(last) === halfOf(b) && b.t - last.t < SAME_BALL_SEC;
    if (secondBounce) {
      last = b;
      return;
    }
    // The toss, or junk before the serve.
    if (!served && !rallying && halfOf(b) === serverEnd && b.t <= f.startT + SERVE_WITHIN) return;
    const maybeServe = served ? faultAt !== null && b.t - faultAt >= SECOND_SERVE_GAP : isServeTime(f, b);
    if (!rallying && maybeServe && halfOf(b) !== serverEnd) {
      const call = asServe(b, serverEnd, f.deuce);
      // Nowhere near the box: a wild fault, or junk. It can't be told which, so it is dropped, and
      // the serve is still to come.
      if (!call) return;
      last = b;
      served = true;
      faultAt = call.call === 'in' ? null : b.t;
      const s = base(b, f.server, serverEnd);
      out.push({
        ...s,
        kind: 'serve',
        court: f.deuce === null ? undefined : f.deuce ? 'deuce' : 'ad',
        direction: call.call === 'out' ? undefined : serveDirection(s.acrossM),
        call,
        kmh: speedOf(b, 'serve'),
      });
      return;
    }
    last = b;
    rallying = true;
    const hitter = otherEnd(halfOf(b));
    const by = hitter === serverEnd ? f.server : otherSide(f.server);
    const call = rallyCall(b.court[0], b.court[1], doubles);
    out.push({ ...base(b, by, hitter), kind: 'rally', call, kmh: speedOf(b, 'rally') });
  });
  return out;
}

/** Everything Seam can say about who hit what in a match. */
export function matchShots(match: MatchInput, vision: VisionInput): MatchShots {
  const frames = framesOf(match, vision);
  const ends = voteEnds(frames);
  const serverEndOf = (f: PointFrame): End => {
    const myEnd = f.swapped ? otherEnd(ends.myStart) : ends.myStart;
    return f.server === 'me' ? myEnd : otherEnd(myEnd);
  };
  const shots = ends.known ? frames.flatMap((f) => shotsInPoint(f, serverEndOf(f), match.kind === 'doubles')) : [];
  const rallyLengths = Object.fromEntries(
    frames.flatMap((f) => {
      const n = cleanShots(f.shots, f.bounces, serverEndOf(f)).length;
      return ends.known && n > 0 ? [[f.index, n]] : [];
    }),
  );
  return {
    shots,
    rallyLengths,
    quality: {
      pointsTimed: frames.length,
      pointsSeen: new Set(shots.map((s) => s.pointIndex)).size,
      used: shots.length,
      bounces: frames.reduce((n, f) => n + f.seen, 0),
      endVotes: { agree: ends.agree, disagree: ends.disagree },
      endsKnown: ends.known,
    },
  };
}

/** Rally balls landing past halfway between service line and baseline, of those that landed in. */
export function deepShare(shots: readonly PlayerShot[]): Ratio {
  const landedIn = shots.filter((s) => s.kind === 'rally' && s.call.call !== 'out');
  return { made: landedIn.filter((s) => depthZone(s.depthM) === 'deep').length, total: landedIn.length };
}

export interface ShotSummary {
  serves: number;
  /** Typical (median) serve, km/h; null with too few to say. There is no "fastest": see MIN_SPEEDS. */
  serveKmh: number | null;
  rallyBalls: number;
  rallyKmh: number | null;
  deep: Ratio;
}

/**
 * Speeds needed before a typical speed is shown. On a phone recording single serves were often 30%
 * off another tracker's reading (0.1 s of error in the hit time is 25%), so only the middle of
 * several is worth showing, and the fastest is mostly the biggest error.
 */
const MIN_SPEEDS = 8;

/** To the nearest 5: the measurement is no finer than that. */
export const roundSpeed = (kmh: number): number => Math.round(kmh / 5) * 5;

export function summariseShots(shots: readonly PlayerShot[], by: Side): ShotSummary {
  const mine = shots.filter((s) => s.by === by);
  const of = (kind: PlayerShot['kind']): PlayerShot[] => mine.filter((s) => s.kind === kind);
  const speeds = (kind: PlayerShot['kind']): number[] =>
    of(kind)
      .map((s) => s.kmh)
      .filter((k): k is number => k !== null)
      .sort((a, b) => b - a);
  const typical = (xs: readonly number[]): number | null => (xs.length >= MIN_SPEEDS ? median(xs) : null);
  return {
    serves: of('serve').length,
    serveKmh: typical(speeds('serve')),
    rallyBalls: of('rally').length,
    rallyKmh: typical(speeds('rally')),
    deep: deepShare(mine),
  };
}
