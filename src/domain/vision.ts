/**
 * Seam Vision results in the app: line calls with match context, per-point shot data and
 * summary stats. Pure functions over the worker's JSON (see vision/seam_vision/pipeline.py).
 *
 * Court coordinates: metres from the centre of the net; x across (±5.485 doubles),
 * y along (−11.885 far baseline … +11.885 near baseline, camera end).
 */
import { ScoreboardSample } from './scoreboard';
import { replay } from './scoring';
import { Match } from './types';

export type Call = 'in' | 'out' | 'close';

export interface VisionSpeed {
  kmh: number;
  hitT: number;
  distanceM: number;
}

export interface VisionBounce {
  t: number;
  img: [number, number];
  court: [number, number];
  rallyCall: Call;
  marginM: number;
  speed: VisionSpeed | null;
}

export interface VisionPlayers {
  t: number;
  near: [number, number] | null;
  far: [number, number] | null;
}

export interface VisionCourt {
  normToCourt: number[][];
  courtToNorm: number[][];
  keypoints: [number, number][];
}

export interface VisionResult {
  version: number;
  court: VisionCourt | null;
  /** [t, x, y] — normalised image coords. */
  ball: [number, number, number][];
  /** Only frames where the ball was really seen (`ball` also fills short gaps with straight lines). */
  ballRaw?: [number, number, number][];
  bounces: VisionBounce[];
  hits: number[];
  /** Racket shots with the hitter's end (audio strikes minus bounce sounds). */
  shots?: { t: number; side: 'near' | 'far' | null }[];
  players: VisionPlayers[];
  /** When the main court camera was on ([start, end] seconds). Absent in older results. */
  views?: [number, number][];
  segments?: { width: number; height: number; offset: number }[];
  /** TV scoreboard readings (broadcasts only, worker v2+). Decoded by domain/scoreboard.ts. */
  scoreboard?: { names: [string, string]; box: number[]; samples: ScoreboardSample[] } | null;
  /** Serve-speed display readings: [first seen, speed, previous value last seen] (worker v2+). */
  speedboard?: { unit: 'mph' | 'kmh'; box: number[]; events: [number, number, number][] } | null;
  /** Timed commentary transcript (broadcasts, worker v2+): used to confirm aces and double faults. */
  commentary?: { t: number; text: string }[] | null;
  /** Hard cuts in the video (seconds): an edited export jumps between points (worker v2+). */
  cuts?: number[];
  /** Length of the analysed video, seconds on the match clock (worker v2+). */
  duration?: number;
  stats: { processingSec?: number; ballVisiblePct?: number };
}

export const HALF_LENGTH = 23.77 / 2;
export const HALF_DOUBLES = 10.97 / 2;
export const HALF_SINGLES = 8.23 / 2;
export const SERVICE_FROM_NET = 6.4;
const BALL_RADIUS = 0.033;
export const CLOSE_MARGIN = 0.12;

export function applyH(h: number[][], x: number, y: number): [number, number] {
  const w = h[2][0] * x + h[2][1] * y + h[2][2];
  return [(h[0][0] * x + h[0][1] * y + h[0][2]) / w, (h[1][0] * x + h[1][1] * y + h[1][2]) / w];
}

export interface LineCall {
  call: Call;
  /** Positive inside, negative outside, metres. */
  marginM: number;
}

const toCall = (margin: number): LineCall => ({
  call: Math.abs(margin) <= CLOSE_MARGIN ? 'close' : margin > 0 ? 'in' : 'out',
  marginM: margin,
});

export function rallyCall(x: number, y: number, doubles = false): LineCall {
  const halfW = doubles ? HALF_DOUBLES : HALF_SINGLES;
  return toCall(Math.min(halfW - Math.abs(x), HALF_LENGTH - Math.abs(y)) + BALL_RADIUS);
}

/**
 * Serve call. `serverNear`: server at the camera end (ball should land at y < 0).
 * `deuce`: serving from the deuce court (server's right). Mirrors seam_vision.geometry.serve_call.
 */
export function serveCall(x: number, y: number, serverNear: boolean, deuce: boolean): LineCall {
  const depth = (serverNear ? -1 : 1) * y;
  const lateral = (deuce ? -1 : 1) * (serverNear ? 1 : -1) * x;
  return toCall(Math.min(depth, SERVICE_FROM_NET - depth, lateral, HALF_SINGLES - lateral) + BALL_RADIUS);
}

export interface PointShots {
  pointIndex: number;
  bounces: (VisionBounce & { kind: 'serve' | 'rally'; call: LineCall })[];
  serveSpeedKmh: number | null;
  /** The final bounce of the rally, if it was out — likely how the point ended. */
  endedOut: boolean;
}

/** Deuce court when an even number of points have been played in the current game / tiebreak. */
const isDeuceCourt = (gamePointsBefore: number): boolean => gamePointsBefore % 2 === 0;

export function shotsByPoint(match: Pick<Match, 'format' | 'firstServer' | 'points'>, vision: Pick<VisionResult, 'bounces' | 'shots'>): PointShots[] {
  const { history } = replay(match.format, match.firstServer, match.points);
  const used = new Set<number>();
  return match.points.flatMap((p, i) => {
    if (p.startT === undefined || p.endT === undefined) return [];
    const before = i === 0 ? null : history[i - 1];
    const gamePointsBefore = before ? before.game.me + before.game.opp : 0;
    const inPoint = vision.bounces
      .map((b, idx) => ({ b, idx }))
      .filter(({ b, idx }) => !used.has(idx) && b.t >= (p.startT as number) - 0.5 && b.t <= (p.endT as number) + 0.5);
    inPoint.forEach(({ idx }) => used.add(idx));
    if (inPoint.length === 0) return [];
    const first = inPoint[0].b;
    const serverNear = first.court[1] < 0; // the serve lands on the half away from the server
    const deuce = isDeuceCourt(gamePointsBefore);
    // Same sanity check as auto-scoring: if the receiver played the first ball, or the
    // server hit again almost immediately, the first bounce was a rally ball, not a serve.
    const receiver = serverNear ? 'far' : 'near';
    const server = serverNear ? 'near' : 'far';
    const shots = (vision.shots ?? []).filter((x) => x.t > first.t - 0.05 && x.t <= (p.endT as number) + 0.5);
    const nextServer = shots.find((x) => x.side === server);
    const firstIsServe =
      !shots.some((x) => x.side === receiver && x.t < (nextServer?.t ?? Infinity)) && !(nextServer && nextServer.t - first.t < 2.5);
    const bounces = inPoint.map(({ b }, k) => {
      const kind: 'serve' | 'rally' = k === 0 && firstIsServe ? 'serve' : 'rally';
      const call = kind === 'serve' ? serveCall(b.court[0], b.court[1], serverNear, deuce) : rallyCall(b.court[0], b.court[1]);
      return { ...b, kind, call };
    });
    const last = bounces[bounces.length - 1];
    return [{ pointIndex: i, bounces, serveSpeedKmh: firstIsServe ? (first.speed?.kmh ?? null) : null, endedOut: last.call.call === 'out' }];
  });
}

export interface VisionSummary {
  bounces: number;
  inPct: number | null;
  close: number;
  out: number;
  avgShotKmh: number | null;
  fastestShotKmh: number | null;
  avgServeKmh: number | null;
  fastestServeKmh: number | null;
  /** Rally balls landing in the back third of the half they reached (a "depth" measure). */
  deepPct: number | null;
}

const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function summarizeVision(points: PointShots[], all: VisionBounce[]): VisionSummary {
  const tagged = points.flatMap((p) => p.bounces);
  const calls = tagged.length ? tagged.map((b) => b.call.call) : all.map((b) => b.rallyCall);
  const decided = calls.filter((c) => c !== 'close');
  const speeds = (tagged.length ? tagged : all).map((b) => b.speed?.kmh).filter((v): v is number => typeof v === 'number');
  const serves = points.map((p) => p.serveSpeedKmh).filter((v): v is number => typeof v === 'number');
  const rally = tagged.filter((b) => b.kind === 'rally');
  const deep = rally.filter((b) => Math.abs(b.court[1]) >= HALF_LENGTH - (HALF_LENGTH - SERVICE_FROM_NET) / 3);
  return {
    bounces: calls.length,
    inPct: decided.length ? decided.filter((c) => c === 'in').length / decided.length : null,
    close: calls.filter((c) => c === 'close').length,
    out: calls.filter((c) => c === 'out').length,
    avgShotKmh: mean(speeds),
    fastestShotKmh: speeds.length ? Math.max(...speeds) : null,
    avgServeKmh: mean(serves),
    fastestServeKmh: serves.length ? Math.max(...serves) : null,
    deepPct: rally.length ? deep.length / rally.length : null,
  };
}

/** Ball positions in the last `trailSec` seconds before `t` (for the review overlay). */
export function ballTrail(ball: VisionResult['ball'], t: number, trailSec = 0.35): [number, number, number][] {
  // Binary search for the first sample at or after t - trailSec.
  let lo = 0;
  let hi = ball.length;
  const from = t - trailSec;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ball[mid][0] < from) lo = mid + 1;
    else hi = mid;
  }
  const out: [number, number, number][] = [];
  for (let i = lo; i < ball.length && ball[i][0] <= t; i++) out.push(ball[i]);
  return out;
}

/** Points within a frame shown with contentFit "contain" in a box of the given size. */
export function containRect(boxW: number, boxH: number, videoW: number, videoH: number): { x: number; y: number; w: number; h: number } {
  if (!(boxW > 0 && boxH > 0 && videoW > 0 && videoH > 0)) return { x: 0, y: 0, w: boxW, h: boxH };
  const scale = Math.min(boxW / videoW, boxH / videoH);
  const w = videoW * scale;
  const h = videoH * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

export interface WorkerHeartbeat {
  last_seen: string;
  status: 'idle' | 'busy';
  queued: number;
}

export type WorkerState =
  | { kind: 'online'; busy: boolean; queued: number; ageSec: number }
  | { kind: 'offline'; lastSeenSec: number | null };

/** A worker that hasn't checked in for this long is treated as offline. */
export const WORKER_STALE_SEC = 30;

export function workerState(beat: WorkerHeartbeat | null, now: number = Date.now()): WorkerState {
  if (!beat) return { kind: 'offline', lastSeenSec: null };
  const ageSec = Math.max(0, (now - Date.parse(beat.last_seen)) / 1000);
  if (!Number.isFinite(ageSec) || ageSec > WORKER_STALE_SEC) {
    return { kind: 'offline', lastSeenSec: Number.isFinite(ageSec) ? ageSec : null };
  }
  return { kind: 'online', busy: beat.status === 'busy', queued: Math.max(0, beat.queued), ageSec };
}

export function describeWorker(state: WorkerState): string {
  if (state.kind === 'offline') {
    if (state.lastSeenSec === null) return 'Worker offline — it has never connected';
    const mins = Math.round(state.lastSeenSec / 60);
    return mins < 60 ? `Worker offline — last seen ${Math.max(1, mins)} min ago` : `Worker offline — last seen ${Math.round(mins / 60)} h ago`;
  }
  if (!state.busy) return state.queued ? `Worker online · ${state.queued} waiting` : 'Worker online · ready';
  return state.queued ? `Worker busy · ${state.queued} waiting` : 'Worker busy · analysing a match';
}
