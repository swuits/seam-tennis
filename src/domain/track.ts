/**
 * Clean a ball track before fitting 3D flights to it (domain/flight.ts).
 *
 * The ball detector reports one position per frame, and on a real recording that position jumps
 * between the ball in play, spare balls lying still on the court, a player bouncing a ball
 * before serving, and the ball on the next court. Physics fitting can't explain those jumps, so
 * the track broke into ~150 "flights" a minute instead of ~30 shots. Here:
 *
 *   1. sightings are linked into tracklets: each new sighting joins the tracklet whose motion
 *      (constant velocity) predicts it best, or starts a new one;
 *   2. tracklets that are too short, or that barely move (a ball lying on the court), go;
 *   3. where two tracklets overlap in time, the busier one is the ball in play.
 *
 * Positions are normalised picture coordinates (0..1), as in VisionResult.ball.
 */

export type Sighting = readonly [number, number, number];

export interface TrackOptions {
  /** A sighting can join a tracklet this far (normalised) from where it predicts the ball. */
  gate: number;
  /** ...plus this share of the predicted step (fast balls are less predictable). */
  gateSpeedShare: number;
  /** A tracklet unseen for this long (s) is closed. */
  maxGap: number;
  /** Fewest sightings in a tracklet worth keeping. */
  minSightings: number;
  /** A tracklet whose sightings all fit in a box this size (normalised diagonal) is a still ball. */
  stillBox: number;
}

export const DEFAULT_TRACK: TrackOptions = { gate: 0.02, gateSpeedShare: 0.6, maxGap: 0.25, minSightings: 4, stillBox: 0.015 };

interface Tracklet {
  pts: Sighting[];
}

const lastOf = (k: Tracklet): Sighting => k.pts[k.pts.length - 1];

/** Where the tracklet expects the ball at time t (constant velocity from its last two sightings). */
function predict(k: Tracklet, t: number): { u: number; v: number; step: number } {
  const a = lastOf(k);
  if (k.pts.length < 2) return { u: a[1], v: a[2], step: 0 };
  const b = k.pts[k.pts.length - 2];
  const dt = a[0] - b[0];
  if (dt <= 0) return { u: a[1], v: a[2], step: 0 };
  const vu = (a[1] - b[1]) / dt;
  const vv = (a[2] - b[2]) / dt;
  const h = t - a[0];
  return { u: a[1] + vu * h, v: a[2] + vv * h, step: Math.hypot(vu * h, vv * h) };
}

/** Link sightings into tracklets (step 1). */
export function linkTracklets(ball: readonly Sighting[], opts: TrackOptions = DEFAULT_TRACK): Sighting[][] {
  const done: Tracklet[] = [];
  let open: Tracklet[] = [];
  for (const s of ball) {
    const [t, u, v] = s;
    const alive: Tracklet[] = [];
    for (const k of open) (t - lastOf(k)[0] > opts.maxGap ? done : alive).push(k);
    open = alive;
    let best: Tracklet | null = null;
    let bestErr = Infinity;
    for (const k of open) {
      if (lastOf(k)[0] >= t) continue;
      const p = predict(k, t);
      const err = Math.hypot(u - p.u, v - p.v);
      if (err <= opts.gate + opts.gateSpeedShare * p.step && err < bestErr) {
        best = k;
        bestErr = err;
      }
    }
    if (best) best.pts.push(s);
    else open.push({ pts: [s] });
  }
  return [...done, ...open].map((k) => k.pts).sort((a, b) => a[0][0] - b[0][0]);
}

const extent = (pts: readonly Sighting[]): number => {
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (const [, u, v] of pts) {
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
  }
  return Math.hypot(u1 - u0, v1 - v0);
};

/** Is this tracklet a ball that could be in play (step 2)? */
export const isMoving = (pts: readonly Sighting[], opts: TrackOptions = DEFAULT_TRACK): boolean =>
  pts.length >= opts.minSightings && extent(pts) >= opts.stillBox;

/**
 * Sightings filled in by straight-line interpolation (older results only kept the gap-filled
 * track): runs of three or more exactly evenly spaced, collinear points. A real ball curves
 * under gravity by more than this tolerance between frames.
 */
export function dropInterpolated(ball: readonly Sighting[], tol = 2.5e-4): Sighting[] {
  const filled = new Array<boolean>(ball.length).fill(false);
  for (let i = 1; i + 1 < ball.length; i++) {
    const [ta, ua, va] = ball[i - 1];
    const [tb, ub, vb] = ball[i];
    const [tc, uc, vc] = ball[i + 1];
    const even = Math.abs(tb - ta - (tc - tb)) < 0.004 && tc - ta < 0.1;
    if (even && Math.abs(ua + uc - 2 * ub) <= tol && Math.abs(va + vc - 2 * vb) <= tol && Math.hypot(uc - ua, vc - va) > 1e-3) filled[i] = true;
  }
  return ball.filter((_, i) => !filled[i]);
}

/**
 * The cleaned track (steps 1-3): only moving tracklets, and where two overlap in time, only the
 * one with more sightings over the overlap's span.
 */
export function cleanTrack(ball: readonly Sighting[], opts: TrackOptions = DEFAULT_TRACK): Sighting[][] {
  const moving = linkTracklets(ball, opts).filter((k) => isMoving(k, opts));
  // Busiest first; a tracklet is kept unless a busier kept one covers most of its time span.
  const byLength = [...moving].sort((a, b) => b.length - a.length);
  const kept: Sighting[][] = [];
  for (const k of byLength) {
    const a = k[0][0];
    const b = k[k.length - 1][0];
    const overlap = kept.reduce((acc, o) => acc + Math.max(0, Math.min(b, o[o.length - 1][0]) - Math.max(a, o[0][0])), 0);
    if (overlap <= 0.5 * Math.max(b - a, 1e-3)) kept.push(k);
  }
  return kept.sort((x, y) => x[0][0] - y[0][0]);
}
