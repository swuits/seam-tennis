/**
 * The Seam mark as a real ball. The logo's seam is lifted onto the front of a sphere and its
 * mirror image runs round the back, so together they make one closed curve, like the seam on a
 * tennis ball. Turned to any whole number of revolutions, it is exactly the flat logo again.
 *
 * Everything is in the mark's 100×100 box. Functions marked 'worklet' run every frame.
 */

export const BALL_CENTRE = 50;
export const BALL_RADIUS = 46;
export const TURN = Math.PI * 2;

/** The logo's seam, a cubic Bézier (same numbers as SEAM_PATH in SeamMark). */
const SEAM = [
  [20, -2],
  [64, 24],
  [36, 76],
  [80, 102],
] as const;
/** The red record dot: centre (from the ball's centre) and radius. */
const DOT = { x: 24, y: -19, r: 9 } as const;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const bezier = (t: number): { x: number; y: number } => {
  const u = 1 - t;
  const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return {
    x: SEAM.reduce((s, p, i) => s + p[0] * w[i], 0) - BALL_CENTRE,
    y: SEAM.reduce((s, p, i) => s + p[1] * w[i], 0) - BALL_CENTRE,
  };
};

const lift = (x: number, y: number): number => Math.sqrt(Math.max(0, BALL_RADIUS ** 2 - x * x - y * y));

/** The closed seam curve on the sphere: front half (the logo), then its mirror round the back. */
export function seamLoop(samples = 40): Vec3[] {
  // The curve is symmetric about its middle, so it enters and leaves the ball at t0 and 1 − t0.
  let lo = 0;
  let hi = 0.5;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const p = bezier(mid);
    if (Math.hypot(p.x, p.y) > BALL_RADIUS) lo = mid;
    else hi = mid;
  }
  const front = Array.from({ length: samples }, (_, i) => {
    const p = bezier(hi + ((1 - 2 * hi) * i) / (samples - 1));
    return { ...p, z: lift(p.x, p.y) };
  });
  const back = front
    .slice(1, -1)
    .reverse()
    .map((p) => ({ ...p, z: -p.z }));
  return [...front, ...back];
}

export const SEAM_LOOP: readonly Vec3[] = seamLoop();
const DOT_POINT: Vec3 = { x: DOT.x, y: DOT.y, z: lift(DOT.x, DOT.y) };

/** Turns a point about an axis lying in the screen plane, at `axis` radians from horizontal. */
export function turn(p: Vec3, angle: number, axis: number): Vec3 {
  'worklet';
  const ax = Math.cos(axis);
  const ay = Math.sin(axis);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const d = (ax * p.x + ay * p.y) * (1 - c);
  return {
    x: p.x * c + ay * p.z * s + ax * d,
    y: p.y * c - ax * p.z * s + ay * d,
    z: p.z * c + (ax * p.y - ay * p.x) * s,
  };
}

const fmt = (n: number): string => {
  'worklet';
  return (n + BALL_CENTRE).toFixed(2);
};

/** SVG path of the part of the seam facing us. Pieces are cut exactly at the ball's edge. */
export function seamPath(loop: readonly Vec3[], angle: number, axis: number): string {
  'worklet';
  let prev = turn(loop[loop.length - 1], angle, axis);
  let drawing = prev.z >= -1e-6;
  let d = drawing ? `M${fmt(prev.x)} ${fmt(prev.y)}` : '';
  for (let i = 0; i < loop.length; i++) {
    const p = turn(loop[i], angle, axis);
    const seen = p.z >= -1e-6;
    const wasSeen = prev.z >= -1e-6;
    if (seen !== wasSeen) {
      const k = prev.z / (prev.z - p.z);
      const x = prev.x + (p.x - prev.x) * k;
      const y = prev.y + (p.y - prev.y) * k;
      d += `${seen || !drawing ? 'M' : 'L'}${fmt(x)} ${fmt(y)}`;
      drawing = seen;
    }
    if (seen) {
      d += `${drawing ? 'L' : 'M'}${fmt(p.x)} ${fmt(p.y)}`;
      drawing = true;
    }
    prev = p;
  }
  return d || 'M-9 -9';
}

/** Where the red dot is, and how big it looks: full size in the logo pose, gone round the back. */
export function dotAt(angle: number, axis: number): { cx: number; cy: number; r: number } {
  'worklet';
  const p = turn(DOT_POINT, angle, axis);
  const facing = Math.max(0, Math.min(1, p.z / DOT_POINT.z));
  return { cx: p.x + BALL_CENTRE, cy: p.y + BALL_CENTRE, r: DOT.r * facing };
}

/** After a flick, the whole turn the ball would coast to: it always comes to rest as the logo. */
export function restingTurn(angle: number, velocity: number): number {
  'worklet';
  const coast = Math.max(-3 * TURN, Math.min(3 * TURN, velocity * 0.45));
  return Math.round((angle + coast) / TURN) * TURN;
}
