/**
 * Auto-scoring: decide who won each point from Seam Vision events.
 *
 * Core rule (as in philippdubach/tennis-vision, MIT): the last hitter wins the rally unless
 * their ball bounced out of the opponent's court. Seam extends it with:
 *   - serve logic (fault / double fault / ace) against the correct service box,
 *   - net balls (the next bounce is on the hitter's own half),
 *   - double bounces and unreturned balls,
 *   - shot-side clean-up (an unseen bounce's sound looks like an extra shot),
 *   - mapping court ends to "me" / "opponent" from the first server and the change-of-ends
 *     rule, so no extra setup is needed,
 *   - a confidence per point so only uncertain ones need a human check.
 *
 * Sides: "near" = camera end (court y > 0), "far" = the other end.
 */
import { scoreBroadcast } from './broadcast';
import { segmentPoints } from './detection/points';
import { currentServer, replay } from './scoring';
import { MatchFormat, Point, PointOutcome, ServeResult, Side, otherSide } from './types';
import { LineCall, rallyCall, serveCall, VisionBounce, VisionResult } from './vision';

export type End = 'near' | 'far';
export const otherEnd = (e: End): End => (e === 'near' ? 'far' : 'near');
export const halfOf = (b: Pick<VisionBounce, 'court'>): End => (b.court[1] > 0 ? 'near' : 'far');

export interface VisionShot {
  t: number;
  side: End | null;
}

export type AutoMethod =
  | 'ace' // serve in, never returned
  | 'doubleFault'
  | 'out' // last ball landed outside the opponent's court
  | 'net' // last ball fell on the hitter's own half
  | 'winner' // last ball landed in and was not returned
  | 'doubleBounce'
  | 'noBounce' // last ball never seen landing: best guess, last hitter wins
  | 'scoreboard' // read from the broadcast's on-screen score (domain/broadcast.ts)
  | 'unknown';

export interface PointInference {
  winner: End;
  method: AutoMethod;
  confidence: number;
  serve: ServeResult | undefined;
  /** How the first serve bounce was called, when seen. */
  serveCall?: LineCall;
}

/** Same player hitting twice within this window means the first "shot" was a bounce sound. */
const SAME_SIDE_MERGE_SEC = 1.5;
/** How long after the last shot we look for its bounce. */
const BOUNCE_AFTER_SHOT_SEC = 3.0;
const CLEAR_MARGIN_M = 0.15;
/** A real second serve comes after a pause; anything quicker is a rally ball. */
const MIN_SECOND_SERVE_GAP_SEC = 2.5;

/** Fill unknown sides by alternation and drop bounce sounds disguised as shots. */
export function cleanShots(shots: readonly VisionShot[], bounces: readonly VisionBounce[], server: End): VisionShot[] {
  const sorted = [...shots].sort((a, b) => a.t - b.t);
  const filled: VisionShot[] = [];
  sorted.forEach((s, i) => {
    if (s.side) {
      filled.push(s);
      return;
    }
    // The hitter is the player on the half where the ball last bounced, else alternate.
    const lastBounce = [...bounces].reverse().find((b) => b.t < s.t && (filled.length === 0 || b.t > filled[filled.length - 1].t));
    const prev = filled[filled.length - 1];
    const side: End = lastBounce ? halfOf(lastBounce) : prev ? otherEnd(prev.side as End) : i === 0 ? server : server;
    filled.push({ t: s.t, side });
  });
  return filled.reduce<VisionShot[]>((acc, s) => {
    const prev = acc[acc.length - 1];
    if (prev && prev.side === s.side && s.t - prev.t < SAME_SIDE_MERGE_SEC) return [...acc.slice(0, -1), s];
    return [...acc, s];
  }, []);
}

const confidenceFromMargin = (call: LineCall, clear: number, close: number): number =>
  call.call === 'close' || Math.abs(call.marginM) < CLEAR_MARGIN_M ? close : clear;

const bounceAfter = (bounces: readonly VisionBounce[], t: number, until = Infinity): VisionBounce | undefined =>
  bounces.find((b) => b.t > t && b.t <= until);

/**
 * Infer the winner of one point.
 * `server`: end the server is at. `deuce`: serving to the deuce court.
 */
export function inferPoint(shotsIn: readonly VisionShot[], bouncesIn: readonly VisionBounce[], server: End, deuce: boolean): PointInference {
  const bounces = [...bouncesIn].sort((a, b) => a.t - b.t);
  const receiver = otherEnd(server);
  const shots = cleanShots(shotsIn, bounces, server);
  const serveIdx = shots.findIndex((s) => s.side === server);
  const serveT = serveIdx >= 0 ? shots[serveIdx].t : (bounces[0]?.t ?? 0) - 0.6;

  // ---- Serve phase ---------------------------------------------------------------------
  const judgeServe = (b: VisionBounce): LineCall => serveCall(b.court[0], b.court[1], server === 'near', deuce);
  let rallyStartT = serveT;
  let serve: ServeResult | undefined = 'first';
  const first = bounceAfter(bounces, serveT - 0.05, serveT + BOUNCE_AFTER_SHOT_SEC);
  let firstCall: LineCall | undefined;
  let penalty = 0;
  // No serve bounce seen: don't claim a first serve nobody saw (stats treat it as unknown).
  if (!first) serve = undefined;
  if (first) {
    firstCall = judgeServe(first);
    // Sanity checks: in a real fault the receiver never plays the ball, and the second serve
    // only comes after a pause. If either fails, this was a rally ball (e.g. the recording
    // or the window started mid-rally), not a serve.
    const nextServerShot = shots.find((s) => s.t > first.t && s.side === server);
    const receiverPlayedIt = shots.some((s) => s.side === receiver && s.t > first.t - 0.05 && s.t < (nextServerShot?.t ?? Infinity));
    const tooQuick = nextServerShot !== undefined && nextServerShot.t - first.t < MIN_SECOND_SERVE_GAP_SEC;
    if (firstCall.call === 'out' && (receiverPlayedIt || tooQuick)) {
      firstCall = undefined;
      serve = undefined;
      penalty = 0.15;
    } else if (firstCall.call === 'out') {
      // Second serve: the server's next shot after the fault (or simply the next bounce).
      const second = nextServerShot;
      const secondBounce = bounceAfter(bounces, second ? second.t - 0.05 : first.t + 0.5, (second?.t ?? first.t) + BOUNCE_AFTER_SHOT_SEC + 1);
      if (secondBounce && secondBounce !== first) {
        const secondCall = judgeServe(secondBounce);
        if (secondCall.call === 'out') {
          return {
            winner: receiver,
            method: 'doubleFault',
            confidence: Math.min(confidenceFromMargin(firstCall, 0.85, 0.5), confidenceFromMargin(secondCall, 0.85, 0.5)),
            serve: 'double',
            serveCall: firstCall,
          };
        }
        serve = 'second';
        rallyStartT = second ? second.t : secondBounce.t - 0.6;
      } else {
        // Fault, then nothing usable seen: most likely the second serve was missed on camera.
        return { winner: receiver, method: 'doubleFault', confidence: 0.35, serve: 'double', serveCall: firstCall };
      }
    }
  }

  // ---- Rally phase ---------------------------------------------------------------------
  const rallyShots = shots.filter((s) => s.t > rallyStartT + 0.05);
  if (rallyShots.length === 0) {
    // Serve landed in (or unseen) and nobody hit it back.
    const serveBounce = bounceAfter(bounces, rallyStartT - 0.05, rallyStartT + BOUNCE_AFTER_SHOT_SEC);
    if (serveBounce) {
      const c = judgeServe(serveBounce);
      if (c.call === 'out') return { winner: receiver, method: 'out', confidence: Math.max(0.1, confidenceFromMargin(c, 0.8, 0.45) - penalty), serve, serveCall: firstCall };
      return { winner: server, method: 'ace', confidence: Math.max(0.1, confidenceFromMargin(c, 0.8, 0.5) - penalty), serve, serveCall: firstCall };
    }
    return { winner: server, method: 'unknown', confidence: Math.max(0.1, 0.2 - penalty), serve, serveCall: firstCall };
  }

  const last = rallyShots[rallyShots.length - 1];
  const hitter = last.side as End;
  const opponent = otherEnd(hitter);
  const landing = bounceAfter(bounces, last.t, last.t + BOUNCE_AFTER_SHOT_SEC);
  if (!landing) {
    return { winner: hitter, method: 'noBounce', confidence: Math.max(0.1, 0.4 - penalty), serve, serveCall: firstCall };
  }
  if (halfOf(landing) === hitter) {
    return { winner: opponent, method: 'net', confidence: Math.max(0.1, 0.7 - penalty), serve, serveCall: firstCall };
  }
  const call = rallyCall(landing.court[0], landing.court[1]);
  if (call.call === 'out' || (call.call === 'close' && call.marginM < 0)) {
    return { winner: opponent, method: 'out', confidence: Math.max(0.1, confidenceFromMargin(call, 0.9, 0.5) - penalty), serve, serveCall: firstCall };
  }
  const second = bounces.find((b) => b.t > landing.t && b.t <= landing.t + 2.5 && halfOf(b) === opponent);
  return {
    winner: hitter,
    method: second ? 'doubleBounce' : 'winner',
    confidence: Math.max(0.1, confidenceFromMargin(call, second ? 0.85 : 0.8, 0.55) - penalty),
    serve,
    serveCall: firstCall,
  };
}

export interface AutoPoint extends Point {
  auto: { method: AutoMethod; confidence: number };
}

export interface AutoScoreResult {
  points: AutoPoint[];
  /** End I started at (inferred from the first serve). */
  myStartEnd: End;
  /** Indexes of points worth a human check. */
  needsReview: number[];
  /** Set when the score came from a TV scoreboard: the names on it and who is on which row. */
  broadcast?: { names?: [string, string]; rows: Record<0 | 1, Side>; complete: boolean };
}

export interface AutoScoreInput {
  format: MatchFormat;
  firstServer: Side;
  /** Use these rally windows (e.g. existing timed points) instead of detecting them. */
  windows?: { startT: number; endT: number }[];
}

export const REVIEW_BELOW = 0.6;

const OUTCOME: Partial<Record<AutoMethod, PointOutcome>> = { ace: 'ace', doubleFault: 'doubleFault', winner: 'winner', doubleBounce: 'winner' };

/** Infer the end I started at: the first serve lands on the half away from the server. */
export function inferStartEnd(firstServer: Side, firstBounce: VisionBounce | undefined, firstShot: VisionShot | undefined): End {
  const serverEnd: End = firstBounce ? otherEnd(halfOf(firstBounce)) : (firstShot?.side ?? 'near');
  return firstServer === 'me' ? serverEnd : otherEnd(serverEnd);
}

/**
 * Rally windows from the strikes heard. When the result says when the main court camera was on
 * (a TV broadcast cuts away between points), each point must sit inside one camera span, so
 * strikes are grouped span by span and windows never cross a cut.
 */
export function rallyWindowsFrom(hits: readonly number[], views?: readonly [number, number][]): { startT: number; endT: number }[] {
  if (!views?.length) return segmentPoints(hits).map((p) => ({ startT: p.startT, endT: p.endT }));
  return views.flatMap(([a, b]) =>
    segmentPoints(hits.filter((t) => t >= a && t <= b)).map((p) => ({ startT: Math.max(a, p.startT), endT: Math.min(b, p.endT) })),
  );
}

export function autoScore(
  input: AutoScoreInput,
  vision: { bounces: VisionBounce[]; shots?: VisionShot[]; hits: number[]; views?: [number, number][] } & Partial<Pick<VisionResult, 'scoreboard' | 'speedboard' | 'duration'>>,
  idFor: (i: number) => string,
): AutoScoreResult {
  // A broadcast prints the score on screen: when it can be read, it beats any ball tracking.
  // (Existing timed points mean the user scored it already; that path compares, not replaces.)
  if (!input.windows?.length) {
    const tv = scoreBroadcast(input, vision, idFor);
    if (tv) {
      const myStartEnd: End = 'near';
      return { points: tv.points, myStartEnd, needsReview: tv.needsReview, broadcast: { names: vision.scoreboard?.names, rows: tv.rows, complete: tv.decode.complete } };
    }
  }
  const bounces = [...vision.bounces].sort((a, b) => a.t - b.t);
  const shots = [...(vision.shots ?? vision.hits.map((t) => ({ t, side: null })))].sort((a, b) => a.t - b.t);
  const windows = input.windows?.length ? input.windows : rallyWindowsFrom(vision.hits, vision.views);
  const inWin = <T extends { t: number }>(xs: T[], w: { startT: number; endT: number }): T[] => xs.filter((x) => x.t >= w.startT && x.t <= w.endT + 1);

  const firstWin = windows[0];
  let myEnd = inferStartEnd(input.firstServer, firstWin ? inWin(bounces, firstWin)[0] : undefined, firstWin ? inWin(shots, firstWin)[0] : undefined);
  const myStartEnd = myEnd;
  const points: AutoPoint[] = [];

  windows.forEach((w, i) => {
    const { state } = replay(input.format, input.firstServer, points);
    if (state.winner) return;
    const serverSide: Side = currentServer(state);
    const serverEnd = serverSide === 'me' ? myEnd : otherEnd(myEnd);
    const deuce = (state.game.me + state.game.opp) % 2 === 0;
    const inf = inferPoint(inWin(shots, w), inWin(bounces, w), serverEnd, deuce);
    const winner: Side = inf.winner === myEnd ? 'me' : 'opp';
    points.push({
      id: idFor(i),
      winner,
      startT: w.startT,
      endT: w.endT,
      serve: inf.serve,
      outcome: OUTCOME[inf.method],
      autoDetected: true,
      auto: { method: inf.method, confidence: Math.round(inf.confidence * 100) / 100 },
    });
    const after = replay(input.format, input.firstServer, points).state;
    if (after.changeEnds) myEnd = otherEnd(myEnd);
  });

  return { points, myStartEnd, needsReview: points.flatMap((p, i) => (p.auto.confidence < REVIEW_BELOW ? [i] : [])) };
}

export interface Disagreement {
  pointIndex: number;
  yours: Side;
  seam: Side;
  method: AutoMethod;
  confidence: number;
}

/** Compare Seam's verdicts with points you already scored (matched by time overlap). */
export function compareWithScored(scored: readonly Point[], auto: readonly AutoPoint[]): { agree: number; checked: number; disagreements: Disagreement[] } {
  let agree = 0;
  let checked = 0;
  const disagreements: Disagreement[] = [];
  scored.forEach((p, i) => {
    if (p.startT === undefined || p.endT === undefined) return;
    const match = auto.find((a) => (a.startT as number) < (p.endT as number) && (a.endT as number) > (p.startT as number));
    if (!match || match.auto.method === 'unknown') return;
    checked += 1;
    if (match.winner === p.winner) agree += 1;
    else disagreements.push({ pointIndex: i, yours: p.winner, seam: match.winner, method: match.auto.method, confidence: match.auto.confidence });
  });
  return { agree, checked, disagreements };
}

export const describeMethod = (m: AutoMethod, winnerName: string, loserName: string): string =>
  ({
    ace: `${winnerName} served an ace`,
    doubleFault: `${loserName} double-faulted`,
    out: `${loserName}'s shot landed out`,
    net: `${loserName} hit into the net`,
    winner: `${winnerName} hit a winner`,
    doubleBounce: `${loserName} didn't reach it`,
    noBounce: `Best guess: ${winnerName} hit last`,
    scoreboard: `${winnerName} won it on the scoreboard`,
    unknown: 'Not enough was seen',
  })[m];

export { otherSide };
