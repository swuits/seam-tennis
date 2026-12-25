/**
 * Score a TV broadcast from what is printed on screen, not just from tracking the ball.
 *
 *   1. Who won each point: the scoreboard, decoded against the rules (domain/scoreboard.ts).
 *   2. How many serves each point took: the stadium's serve-speed display changes once per
 *      serve. Its readings are assigned to the point they belong to (the broadcast often cuts to
 *      replays and shows a double fault's second serve only afterwards), then checked against
 *      what tennis says a second serve looks like: much slower than a first serve.
 *   3. Aces and double faults: a serve nobody hits back is followed by silence; a rally is not.
 *      Racket strikes heard in the audio decide it.
 *
 * Each point keeps the evidence it was decided on, and a confidence, so the app can flag the
 * few that deserve a look.
 */
import { DecodedPoint, decodeScoreboard, Row, rowSides, ScoreboardDecode } from './scoreboard';
import { replay } from './scoring';
import { MatchFormat, Point, PointOutcome, ServeResult, Side } from './types';
import type { VisionResult } from './vision';

export interface SpeedEvent {
  /** When the new speed was first on screen. */
  t: number;
  speed: number;
  /** When the previous speed was last on screen: the serve happened in (since, t]. */
  since: number;
}

/** A reading seen within this long of the previous one was watched live, so the serve was just before `t`. */
const LIVE_GAP_SEC = 3;

export const toSpeedEvents = (events: readonly [number, number, number][]): SpeedEvent[] =>
  events.map(([t, speed, since]) => ({ t, speed, since: since ?? t }));

/** Best guess of when a serve was struck, from a speed reading. */
export const serveTime = (e: SpeedEvent): number => (e.t - e.since <= LIVE_GAP_SEC ? e.t - 1 : e.since + 0.5);

/** A replay shows an old speed for a few seconds, then the live value returns. */
const REPLAY_MAX_SEC = 15;
/** How far back a replay reaches: the last few serves, within a few minutes. */
const REPLAY_LOOKBACK = 4;
const REPLAY_LOOKBACK_SEC = 240;
/** Two readings this close in speed, in one point, are one serve read twice (or a let). */
const SAME_SERVE_MPH = 2;

/**
 * Drop readings that are not new serves: a replay puts an older speed back on the board for a
 * few seconds (live A, replayed B, live A again), and a misread does the same.
 */
export function dropReplays(events: readonly SpeedEvent[]): SpeedEvent[] {
  const xs = [...events].sort((a, b) => a.t - b.t);
  const out: SpeedEvent[] = [];
  for (let i = 0; i < xs.length; i++) {
    const e = xs[i];
    const prev = out[out.length - 1];
    const next = xs[i + 1];
    if (prev && next && next.speed === prev.speed && next.t - e.t < REPLAY_MAX_SEC) {
      i += 1; // skip the replayed value and the live value coming back
      continue;
    }
    // First seen right after a cut, and exactly the speed of a recent serve: a replay of it.
    const afterCut = e.t - e.since > LIVE_GAP_SEC;
    if (afterCut && out.slice(-REPLAY_LOOKBACK).some((x) => x.speed === e.speed && e.t - x.t < REPLAY_LOOKBACK_SEC)) continue;
    out.push(e);
  }
  return out;
}

/**
 * Speed readings per point. Point i ran from when point i−1's score appeared to when its own did.
 * A reading belongs to the point during which its serve was struck. When the camera was away at
 * the time and the gap spans the end of a point, the speed decides: a slow (second-serve) speed
 * is the end of the earlier point (a double fault followed by replays); a fast one is the next
 * point's first serve, struck after the camera came back.
 */
export function assignServes(
  points: readonly Pick<DecodedPoint, 'seenAt'>[],
  events: readonly SpeedEvent[],
  isSlow: (e: SpeedEvent, point: number) => boolean = () => true,
): SpeedEvent[][] {
  const out: SpeedEvent[][] = points.map(() => []);
  const ends = points.map((p) => p.seenAt);
  const pointAt = (t: number) => ends.findIndex((end) => end >= t);
  dropReplays(events).forEach((e) => {
    const live = e.t - e.since <= LIVE_GAP_SEC;
    let i = pointAt(live ? e.t - 1 : e.since + 0.5);
    if (!live) {
      const later = pointAt(e.t - 1);
      if (later > i && i >= 0 && !isSlow(e, i)) i = later;
    }
    if (i < 0) return;
    const same = out[i].find((x) => Math.abs(x.speed - e.speed) <= SAME_SERVE_MPH);
    if (!same) out[i].push(e);
  });
  return out;
}

/**
 * The speed separating a player's first serves from second serves: the midpoint of a two-group
 * split of their serve speeds. Null when there are too few serves or no clear two groups.
 */
export function secondServeBelow(speeds: readonly number[], minGap = 8): number | null {
  if (speeds.length < 8) return null;
  const xs = [...speeds].sort((a, b) => a - b);
  let lo = xs[0];
  let hi = xs[xs.length - 1];
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    const a = xs.filter((x) => x < mid);
    const b = xs.filter((x) => x >= mid);
    if (!a.length || !b.length) return null;
    const na = a.reduce((s, x) => s + x, 0) / a.length;
    const nb = b.reduce((s, x) => s + x, 0) / b.length;
    if (na === lo && nb === hi) break;
    lo = na;
    hi = nb;
  }
  return hi - lo >= minGap ? (lo + hi) / 2 : null;
}

export interface ServeEvidence {
  speeds: SpeedEvent[];
  /** Times of racket strikes heard during the point (audio). */
  hits: readonly number[];
  /** Below this a serve is a second serve, for this server; null if unknown. */
  secondBelow: number | null;
}

export interface ServeVerdict {
  serve: ServeResult | undefined;
  /** Serve that started the rally (or the last fault), seconds; undefined when unseen. */
  inPlayT?: number;
  confidence: number;
}

/** Commentators react to a point a few seconds after it ends (and after the score updates). */
const COMMENTARY_LAG_SEC = 6;

export type CommentaryCall = 'ace' | 'doubleFault';

/** Calls made in the commentary ("ace", "double fault"), from timed transcript segments. */
export function commentaryCalls(segments: readonly { t: number; text: string }[]): { t: number; call: CommentaryCall }[] {
  return segments.flatMap((s) => {
    const text = s.text.toLowerCase();
    const out: { t: number; call: CommentaryCall }[] = [];
    // "ace" as a word, not "face", "race", "place"; and not "ace of"/"aces this year" chatter is
    // hard to rule out, so the call must also fit the point (server won) to count.
    if (/(^|[^a-z])aces?([^a-z]|$)/.test(text)) out.push({ t: s.t, call: 'ace' });
    if (/double[- ]?fault/.test(text)) out.push({ t: s.t, call: 'doubleFault' });
    return out;
  });
}

/** How far below the first/second split a lone reading must be to count as a second serve. */
const SINGLE_SLOW_MARGIN = 5;

/** Strikes after a serve before the point's silence: 0 means nobody hit it back. */
export function strikesAfter(hits: readonly number[], t: number, until: number): number {
  return hits.filter((h) => h > t + 0.35 && h <= until).length;
}

/** First serve in, second serve, or (with the point lost by the server) possibly a double fault. */
export function judgeServes(ev: ServeEvidence): ServeVerdict {
  const n = ev.speeds.length;
  // Nothing read (the board was never on screen): unknown, rather than a guess the stats would count.
  if (n === 0) return { serve: undefined, confidence: 0.3 };
  const last = ev.speeds[n - 1];
  const slow = ev.secondBelow !== null && last.speed < ev.secondBelow;
  if (n >= 2) {
    // Two readings: a fault and a second serve. If both read fast, one is likely a let or a
    // misread; trust the speed rule when we have one.
    const firstFast = ev.secondBelow === null || ev.speeds[0].speed >= ev.secondBelow;
    if (ev.secondBelow !== null && !slow && !firstFast) return { serve: 'second', inPlayT: serveTime(last), confidence: 0.6 };
    return { serve: 'second', inPlayT: serveTime(last), confidence: slow ? 0.9 : 0.7 };
  }
  // One reading only: a slow speed means the fault went unseen, but slow first serves exist,
  // so it has to be clearly in second-serve territory.
  if (ev.secondBelow !== null && last.speed < ev.secondBelow - SINGLE_SLOW_MARGIN) return { serve: 'second', inPlayT: serveTime(last), confidence: 0.75 };
  if (slow) return { serve: 'first', inPlayT: serveTime(last), confidence: 0.55 };
  return { serve: 'first', inPlayT: serveTime(last), confidence: ev.secondBelow === null ? 0.6 : 0.8 };
}

export interface BroadcastPoint extends Point {
  auto: { method: 'scoreboard'; confidence: number };
}

export interface BroadcastScore {
  points: BroadcastPoint[];
  decode: ScoreboardDecode;
  /** Player on each scoreboard row. */
  rows: Record<Row, Side>;
  /** Readings of the serve-speed display used, and its unit. */
  speedUnit?: 'mph' | 'kmh';
  needsReview: number[];
}

const REVIEW_BELOW = 0.6;

/**
 * Score a broadcast from its scoreboard and serve-speed readings. Returns null when the video
 * has no readable scoreboard (a phone recording), so the caller falls back to ball tracking.
 */
export function scoreBroadcast(
  input: { format: MatchFormat; firstServer: Side },
  vision: Pick<VisionResult, 'scoreboard' | 'speedboard' | 'hits' | 'duration' | 'views' | 'commentary'>,
  idFor: (i: number) => string,
): BroadcastScore | null {
  if (!vision.scoreboard?.samples.length) return null;
  const decode = decodeScoreboard({ samples: vision.scoreboard.samples }, input.format, { videoEnd: vision.duration });
  if (!decode || decode.points.length < 3) return null;
  const rows = rowSides(decode, input.firstServer);
  const winners: Point[] = decode.points.map((p, i) => ({ id: idFor(i), winner: rows[p.winnerRow] }));
  const { contexts } = replay(input.format, input.firstServer, winners);
  const servers = contexts.map((c) => c.server);

  const events = toSpeedEvents(vision.speedboard?.events ?? []);
  // Pass 1 assigns readings naively to learn each server's first/second-serve split; pass 2 uses
  // that split to place readings seen only after a camera cut.
  const thresholds = (per: SpeedEvent[][]): Record<Side, number | null> => ({
    me: secondServeBelow(per.flatMap((es, i) => (servers[i] === 'me' ? es.map((e) => e.speed) : []))),
    opp: secondServeBelow(per.flatMap((es, i) => (servers[i] === 'opp' ? es.map((e) => e.speed) : []))),
  });
  const first = thresholds(assignServes(decode.points, events));
  const perPoint = assignServes(decode.points, events, (e, i) => {
    const t = first[servers[i]];
    return t === null || e.speed < t;
  });
  const below = thresholds(perPoint);
  const hits = [...vision.hits].sort((a, b) => a - b);
  const views = vision.views ?? [];
  const onCamera = (a: number, b: number): number => {
    if (!views.length) return 1;
    let seen = 0;
    let n = 0;
    for (let t = a; t < b; t += 0.25, n += 1) if (views.some(([x, y]) => t >= x && t <= y)) seen += 1;
    return n ? seen / n : 1;
  };
  const said = commentaryCalls(vision.commentary ?? []);

  const points: BroadcastPoint[] = decode.points.map((dp, i) => {
    const server = servers[i];
    const winner = rows[dp.winnerRow];
    const startT = i === 0 ? Math.max(0, dp.lastBefore - 60) : decode.points[i - 1].seenAt;
    const endT = dp.seenAt;
    const pointHits = hits.filter((h) => h > startT && h <= endT);
    const verdict = judgeServes({ speeds: perPoint[i], hits: pointHits, secondBelow: below[server] });
    let serve = verdict.serve;
    let outcome: PointOutcome | undefined;
    const last = perPoint[i][perPoint[i].length - 1];
    const heard = said.filter((c) => c.t >= startT && c.t <= endT + COMMENTARY_LAG_SEC);
    if (verdict.inPlayT !== undefined && last) {
      const st = verdict.inPlayT;
      const live = last.t - last.since <= LIVE_GAP_SEC;
      const replies = strikesAfter(pointHits, st, st + 2.5);
      // A double fault ends the point on the spot: the director cuts away within a couple of
      // seconds, or the score changes almost at once. A rally (even a one-shot return winner)
      // stays on the main camera and takes longer.
      const quickEnd = live ? onCamera(st, st + 3) < 0.9 || endT - st <= 3 : endT - last.since <= 3.5;
      if (serve === 'second' && winner !== server && ((replies === 0 && quickEnd) || heard.some((c) => c.call === 'doubleFault'))) {
        serve = 'double';
        outcome = 'doubleFault';
      }
    }
    // Aces can't be told from a return error by sound or a low-resolution picture, but
    // commentators call them.
    if (!outcome && winner === server && serve !== 'double' && heard.some((c) => c.call === 'ace')) outcome = 'ace';
    if (!outcome && winner !== server && heard.some((c) => c.call === 'doubleFault') && perPoint[i].length !== 1) {
      serve = 'double';
      outcome = 'doubleFault';
    }
    const scoreConfidence = dp.inferred ? 0.85 : dp.confirmed ? 0.99 : 0.9;
    return {
      id: idFor(i),
      winner,
      startT,
      endT,
      serve,
      outcome,
      autoDetected: true,
      auto: { method: 'scoreboard', confidence: Math.round(Math.min(scoreConfidence, 0.5 + verdict.confidence / 2) * 100) / 100 },
    };
  });
  return {
    points,
    decode,
    rows,
    speedUnit: vision.speedboard?.unit,
    needsReview: points.flatMap((p, i) => (p.auto.confidence < REVIEW_BELOW ? [i] : [])),
  };
}
