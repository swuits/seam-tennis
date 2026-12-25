/**
 * Ball flights in 3D from a single camera.
 *
 * Between a racket and a bounce (or the next racket), a tennis ball follows physics: gravity plus
 * air drag (spin is left out). With a calibrated camera (domain/camera.ts), each flight's start
 * position and velocity can be fitted to the 2D track, so Seam knows where the ball really was,
 * including its height. That is what a flat picture can't say: a ball high in the air above the
 * far baseline and one bouncing at the service line can sit on the same pixel.
 *
 * From the chain of flights:
 *   hit     the ball reverses along the court; the hitter is the player it now moves away from
 *           (this works even when that player is out of the picture);
 *   bounce  a flight comes down to the court and the next one carries on the same way; the landing
 *           point is exact;
 *   net     a flight reaches the net line lower than the net.
 */
import { Camera, project, Vec3, backProject } from './camera';

export const G = 9.81;
/** Quadratic drag for a tennis ball: ½·ρ·Cd·A / m ≈ 0.5·1.2·0.55·0.0035 / 0.057 per metre. */
export const DRAG = 0.02;
const NET_HEIGHT_M = 0.95; // 0.914 at the centre, 1.07 at the posts
const STEP = 1 / 240;

export interface FlightState {
  t0: number;
  p: Vec3;
  v: Vec3;
}

/** Position at time t (s), integrating gravity and drag. */
export function positionAt(s: FlightState, t: number, drag = DRAG): Vec3 {
  let p: Vec3 = [...s.p];
  let v: Vec3 = [...s.v];
  let time = s.t0;
  const dir = t >= s.t0 ? 1 : -1;
  while ((t - time) * dir > 1e-9) {
    const h = Math.min(STEP, Math.abs(t - time)) * dir;
    const acc = (vv: Vec3): Vec3 => {
      const speed = Math.hypot(vv[0], vv[1], vv[2]);
      return [-drag * speed * vv[0], -drag * speed * vv[1], -drag * speed * vv[2] - G];
    };
    // Midpoint (RK2): accurate to well under a centimetre over a shot.
    const a1 = acc(v);
    const vm: Vec3 = [v[0] + (a1[0] * h) / 2, v[1] + (a1[1] * h) / 2, v[2] + (a1[2] * h) / 2];
    const pm = vm;
    const a2 = acc(vm);
    p = [p[0] + pm[0] * h, p[1] + pm[1] * h, p[2] + pm[2] * h];
    v = [v[0] + a2[0] * h, v[1] + a2[1] * h, v[2] + a2[2] * h];
    time += h;
  }
  return p;
}

export interface Obs {
  t: number;
  /** Normalised picture coordinates. */
  u: number;
  v: number;
}

/** A soft constraint on where a flight starts (metres), e.g. "where the last one landed". */
export interface StartPrior {
  p: Vec3;
  sigma: number;
}
/** How many pixels of reprojection error one sigma of start-position error is worth. */
const PRIOR_PX = 4;

/** Reprojection residuals (pixels) of a flight against observations, plus the start prior. */
function residuals(cam: Camera, s: FlightState, obs: readonly Obs[], prior?: StartPrior): number[] {
  const out: number[] = [];
  if (prior) for (let k = 0; k < 3; k++) out.push(((s.p[k] - prior.p[k]) / prior.sigma) * PRIOR_PX);
  for (const o of obs) {
    const q = project(cam, positionAt(s, o.t));
    if (!q) {
      out.push(1e3, 1e3);
      continue;
    }
    out.push((q[0] - o.u) * cam.width, (q[1] - o.v) * cam.height);
  }
  return out;
}

const pack = (s: FlightState): number[] => [...s.p, ...s.v];
const unpack = (t0: number, x: number[]): FlightState => ({ t0, p: [x[0], x[1], x[2]], v: [x[3], x[4], x[5]] });

function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r][c] / M[c][c];
      for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** Levenberg–Marquardt on the six flight parameters; returns the fit and its RMS error (px). */
export function fitFlight(cam: Camera, obs: readonly Obs[], init: FlightState, iterations = 25, prior?: StartPrior): { state: FlightState; rms: number } {
  let x = pack(init);
  const t0 = init.t0;
  let r = residuals(cam, unpack(t0, x), obs, prior);
  let cost = r.reduce((a, b) => a + b * b, 0);
  let lambda = 1e-2;
  for (let it = 0; it < iterations; it++) {
    const J: number[][] = r.map(() => new Array(6).fill(0));
    for (let k = 0; k < 6; k++) {
      const eps = k < 3 ? 1e-3 : 1e-2;
      const xp = [...x];
      xp[k] += eps;
      const rp = residuals(cam, unpack(t0, xp), obs, prior);
      for (let i = 0; i < r.length; i++) J[i][k] = (rp[i] - r[i]) / eps;
    }
    const JtJ = Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (_, j) => J.reduce((a, row) => a + row[i] * row[j], 0)));
    const Jtr = Array.from({ length: 6 }, (_, i) => J.reduce((a, row, k) => a + row[i] * r[k], 0));
    let improved = false;
    for (let tries = 0; tries < 6 && !improved; tries++) {
      const A = JtJ.map((row, i) => row.map((v, j) => (i === j ? v * (1 + lambda) + 1e-9 : v)));
      const dx = solve(A, Jtr.map((g) => -g));
      if (!dx) {
        lambda *= 10;
        continue;
      }
      const xn = x.map((v, i) => v + dx[i]);
      const rn = residuals(cam, unpack(t0, xn), obs, prior);
      const cn = rn.reduce((a, b) => a + b * b, 0);
      if (cn < cost) {
        x = xn;
        r = rn;
        const done = cost - cn < 1e-6 * cost;
        cost = cn;
        lambda = Math.max(lambda / 3, 1e-7);
        improved = true;
        if (done) it = iterations;
      } else lambda *= 10;
    }
    if (!improved) break;
  }
  return { state: unpack(t0, x), rms: Math.sqrt(cost / Math.max(1, r.length)) };
}

/** A starting guess: the ball 1 m up at the first and last sightings, a lob-free arc between. */
export function initialGuess(cam: Camera, obs: readonly Obs[], height = 1): FlightState | null {
  const a = obs[0];
  const b = obs[obs.length - 1];
  const pa = backProject(cam, a.u, a.v, height);
  const pb = backProject(cam, b.u, b.v, height);
  if (!pa || !pb) return null;
  const T = Math.max(b.t - a.t, 1 / 60);
  return { t0: a.t, p: pa, v: [(pb[0] - pa[0]) / T, (pb[1] - pa[1]) / T, (G * T) / 2] };
}

export interface Flight {
  state: FlightState;
  start: number;
  end: number;
  obs: Obs[];
  rms: number;
  /** How it began: struck, bounced off the court, or unknown (after a gap). */
  begins: 'hit' | 'bounce' | 'unknown';
}

export interface FlightOptions {
  /** A sighting this far (px) from the fitted flight ends it (or is an outlier). */
  breakPx: number;
  /** Fewest sightings that make a flight. */
  minObs: number;
  /** A gap longer than this (s) without the ball ends a flight. */
  maxGap: number;
}

export const DEFAULT_FLIGHT: FlightOptions = { breakPx: 9, minObs: 5, maxGap: 0.5 };

/** Fit a flight to sightings; null when no physical flight explains them. */
function fitObs(cam: Camera, obs: Obs[]): { state: FlightState; rms: number } | null {
  let best: { state: FlightState; rms: number } | null = null;
  for (const h of [0.8, 1.6]) {
    const init = initialGuess(cam, obs, h);
    if (!init) continue;
    const fit = fitFlight(cam, obs, init);
    if (!best || fit.rms < best.rms) best = fit;
  }
  return best;
}

const plausible = (s: FlightState): boolean => {
  const speed = Math.hypot(...s.v);
  return speed < 75 && s.p[2] > -0.5 && s.p[2] < 12 && Math.abs(s.p[0]) < 15 && Math.abs(s.p[1]) < 25;
};

/** Ground restitution: what a court bounce keeps of the ball's speed (along, and up). */
const KEEP_ALONG = 0.75;
const KEEP_UP = 0.7;

/**
 * Fit the flight that follows `prev` straight on, under both hypotheses, anchored to where `prev`
 * ended: a bounce (it starts on the court where `prev` comes down, carrying on the same way) or a
 * hit (it starts where the ball was, heading back). Short arcs can't fix their own depth; this
 * continuity does.
 */
function fitAfter(cam: Camera, prev: Flight, obs: Obs[]): { state: FlightState; rms: number; begins: 'hit' | 'bounce'; prior: StartPrior } | null {
  const t0 = obs[0].t;
  const options: { state: FlightState; rms: number; begins: 'hit' | 'bounce'; prior: StartPrior }[] = [];
  // Bounce: where did prev reach the court, and how was it moving?
  const land = landingTime(prev.state, prev.end - 0.15, t0 - prev.end + 0.6);
  if (land !== null && land <= t0 + 0.05) {
    const at = positionAt(prev.state, land);
    const vin = velocityAt(prev.state, land);
    const vout: Vec3 = [vin[0] * KEEP_ALONG, vin[1] * KEEP_ALONG, -vin[2] * KEEP_UP];
    const init = { t0: land, p: [at[0], at[1], 0] as Vec3, v: vout };
    const prior = { p: [at[0], at[1], 0] as Vec3, sigma: 0.4 };
    const fit = fitFlight(cam, obs, init, 25, prior);
    options.push({ ...fit, begins: 'bounce', prior });
  }
  // Hit: the ball turned round somewhere along prev's path between its last sighting and this
  // one (the ball can be unseen for a few frames around the racket). Try a few moments.
  const gap = Math.max(0, t0 - prev.end);
  for (let k = 0; k <= 3; k++) {
    const tHit = Math.min(prev.end + (gap * k) / 3, t0);
    const at = positionAt(prev.state, tHit);
    const vin = velocityAt(prev.state, tHit);
    const speed = Math.max(10, Math.hypot(vin[0], vin[1]));
    const init = { t0: tHit, p: at, v: [-vin[0] * 0.3, -Math.sign(vin[1]) * speed, 4] as Vec3 };
    const hitPrior = { p: at, sigma: 0.6 };
    const fitHit = fitFlight(cam, obs, init, 25, hitPrior);
    options.push({ ...fitHit, begins: 'hit', prior: hitPrior });
  }
  const ok = options.filter((o) => plausible(o.state));
  if (!ok.length) return null;
  return ok.reduce((a, b) => (b.rms < a.rms ? b : a));
}

/**
 * Split a ball track into flights: grow a flight one sighting at a time while physics still
 * explains it; a sighting that doesn't fit (and isn't a lone false detection) starts the next.
 */
export function segmentFlights(cam: Camera, track: readonly Obs[], opts: FlightOptions = DEFAULT_FLIGHT): Flight[] {
  const flights: Flight[] = [];
  let i = 0;
  while (i + opts.minObs <= track.length) {
    // Seed: the next minObs sightings without a long gap.
    const seed = track.slice(i, i + opts.minObs);
    if (seed.some((o, k) => k > 0 && o.t - seed[k - 1].t > opts.maxGap)) {
      i += 1;
      continue;
    }
    const prev = flights[flights.length - 1];
    const follows = prev && seed[0].t - prev.end <= opts.maxGap;
    let begins: Flight['begins'] = 'unknown';
    let prior: StartPrior | undefined;
    let fit: { state: FlightState; rms: number } | null = null;
    if (follows) {
      const after = fitAfter(cam, prev, seed);
      if (after && after.rms <= opts.breakPx / 2) {
        fit = after;
        begins = after.begins;
        prior = after.prior;
      }
    }
    if (!fit) {
      fit = fitObs(cam, seed);
      if (!fit || fit.rms > opts.breakPx / 2 || !plausible(fit.state)) {
        i += 1;
        continue;
      }
    }
    const obs = [...seed];
    let j = i + opts.minObs;
    let misses = 0;
    while (j < track.length) {
      const o = track[j];
      if (o.t - obs[obs.length - 1].t > opts.maxGap) break;
      const q = project(cam, positionAt(fit.state, o.t));
      const err = q ? Math.hypot((q[0] - o.u) * cam.width, (q[1] - o.v) * cam.height) : Infinity;
      if (err <= opts.breakPx) {
        obs.push(o);
        if (obs.length % 3 === 0) {
          const re = fitFlight(cam, obs, fit.state, 8, prior);
          if (re.rms <= opts.breakPx / 2 && plausible(re.state)) fit = re;
        }
        misses = 0;
        j += 1;
        continue;
      }
      // A lone stray detection: skip it if the next sighting fits again.
      const next = track[j + 1];
      const qn = next ? project(cam, positionAt(fit.state, next.t)) : null;
      const errNext = next && qn ? Math.hypot((qn[0] - next.u) * cam.width, (qn[1] - next.v) * cam.height) : Infinity;
      if (misses === 0 && errNext <= opts.breakPx) {
        misses += 1;
        j += 1;
        continue;
      }
      break;
    }
    const final = fitFlight(cam, obs, fit.state, 15, prior);
    if (plausible(final.state)) fit = final;
    flights.push({ state: fit.state, start: obs[0].t, end: obs[obs.length - 1].t, obs, rms: fit.rms, begins });
    i = j;
  }
  return flights;
}

export type FlightEvent =
  | { kind: 'hit'; t: number; side: 'near' | 'far'; at: Vec3 }
  | { kind: 'bounce'; t: number; at: Vec3 }
  | { kind: 'net'; t: number; side: 'near' | 'far' };

/** Velocity at time t (finite difference of the integrated path). */
function velocityAt(s: FlightState, t: number): Vec3 {
  const a = positionAt(s, t - 0.005);
  const b = positionAt(s, t + 0.005);
  return [(b[0] - a[0]) / 0.01, (b[1] - a[1]) / 0.01, (b[2] - a[2]) / 0.01];
}

/** When (if ever, within `limit` s after `from`) a flight comes down to the court. */
function landingTime(s: FlightState, from: number, limit: number): number | null {
  let prev = positionAt(s, from)[2];
  for (let t = from + 0.01; t <= from + limit; t += 0.01) {
    const z = positionAt(s, t)[2];
    if (prev > 0 && z <= 0) return t;
    prev = z;
  }
  return null;
}

/**
 * Hits, bounces and net balls from consecutive flights. Near = the camera's end (court y > 0).
 * The first flight's start is reported as a hit too (usually the serve).
 */
export function flightEvents(flights: readonly Flight[], maxJoin = 0.8): FlightEvent[] {
  const events: FlightEvent[] = [];
  flights.forEach((f, k) => {
    const vStart = velocityAt(f.state, f.start);
    const prev = flights[k - 1];
    const joined = prev && f.start - prev.end <= maxJoin;
    const isHit = f.begins === 'hit' || (f.begins === 'unknown' && (!joined || Math.sign(velocityAt(prev.state, prev.end)[1]) !== Math.sign(vStart[1])));
    if (f.begins === 'bounce') {
      events.push({ kind: 'bounce', t: f.state.t0, at: positionAt(f.state, f.state.t0) });
    } else if (isHit) {
      // A new direction along the court: struck by the player it moves away from.
      const at = positionAt(f.state, f.start);
      events.push({ kind: 'hit', t: f.start, side: vStart[1] < 0 ? 'near' : 'far', at });
    } else {
      // Same direction: the previous flight landed.
      const land = landingTime(prev.state, prev.end - 0.1, f.start - prev.end + 0.4) ?? (prev.end + f.start) / 2;
      events.push({ kind: 'bounce', t: land, at: positionAt(prev.state, land) });
    }
    // Did this flight reach the net line, and was it high enough?
    const p0 = positionAt(f.state, f.start);
    const p1 = positionAt(f.state, f.end);
    if (Math.sign(p0[1]) !== Math.sign(p1[1]) && p0[1] !== 0) {
      // Find the crossing.
      let lo = f.start;
      let hi = f.end;
      for (let it = 0; it < 30; it++) {
        const mid = (lo + hi) / 2;
        if (Math.sign(positionAt(f.state, mid)[1]) === Math.sign(p0[1])) lo = mid;
        else hi = mid;
      }
      const z = positionAt(f.state, lo)[2];
      if (z < NET_HEIGHT_M) events.push({ kind: 'net', t: lo, side: p0[1] > 0 ? 'near' : 'far' });
    }
  });
  // The last flight may land after its last sighting.
  const last = flights[flights.length - 1];
  if (last) {
    const land = landingTime(last.state, last.end - 0.1, 1.5);
    if (land !== null) {
      const at = positionAt(last.state, land);
      if (Math.abs(at[1]) < 20 && Math.abs(at[0]) < 12) events.push({ kind: 'bounce', t: land, at });
    }
  }
  return events.sort((a, b) => a.t - b.t);
}

/**
 * Shots and bounces for auto-scoring, from the 3D flights of a whole ball track: what
 * domain/autoscore.ts otherwise gets from audio strikes and the 2D bounce detector.
 */
export function rallyEvents(
  cam: Camera,
  ball: readonly [number, number, number][],
  opts: FlightOptions = DEFAULT_FLIGHT,
): { shots: { t: number; side: 'near' | 'far' }[]; bounces: { t: number; court: [number, number] }[]; flights: Flight[] } {
  const track: Obs[] = ball.map(([t, u, v]) => ({ t, u, v }));
  const flights = segmentFlights(cam, track, opts);
  const events = flightEvents(flights);
  return {
    shots: events.flatMap((e) => (e.kind === 'hit' ? [{ t: e.t, side: e.side }] : [])),
    bounces: events.flatMap((e) => (e.kind === 'bounce' && Math.abs(e.at[2]) < 0.5 ? [{ t: e.t, court: [e.at[0], e.at[1]] as [number, number] }] : [])),
    flights,
  };
}
