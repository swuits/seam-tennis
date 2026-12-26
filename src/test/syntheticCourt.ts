/** Draws a tennis court as a phone on the back fence would see it, with exact ground truth. */
import { GreyImage, Pt } from '@/domain/capture/court';

export interface Scene {
  /** Metres behind the near baseline, above the ground, and to the side of the centre mark. */
  back: number;
  up: number;
  side: number;
  /** Horizontal field of view, degrees (about 65 for the 1x lens, 104 for 0.5x). */
  fov: number;
  /** Turned right, tilted down, and rolled clockwise, degrees. */
  pan: number;
  down: number;
  roll: number;
  ground: number;
  paint: number;
  noise: number;
  /** Dark shadow stripes from fence posts and trees. */
  shadows: number;
  /** Extra line-like clutter: fences, benches, the next court. */
  clutter: number;
  seed: number;
}

export const random = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const L = 11.885, S = 6.4, W1 = 4.115, W2 = 5.485, LINE = 0.05;
const rad = (d: number): number => (d * Math.PI) / 180;

function camera(s: Scene, w: number, h: number) {
  const f = w / 2 / Math.tan(rad(s.fov) / 2);
  const [cp, sp, cd, sd, cr, sr] = [Math.cos(rad(s.pan)), Math.sin(rad(s.pan)), Math.cos(rad(s.down)), Math.sin(rad(s.down)), Math.cos(rad(s.roll)), Math.sin(rad(s.roll))];
  // World: x right, y towards the camera, z up. Camera looks along -y.
  const right = [cp, sp, 0], ahead = [sp * cd, -cp * cd, -sd], downward = [-sp * sd, cp * sd, -cd];
  const eye = [s.side, L + s.back, s.up];
  const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return {
    project: (x: number, y: number, z = 0): Pt | null => {
      const v = [x - eye[0], y - eye[1], z - eye[2]];
      const d = dot(v, ahead);
      if (d <= 0.05) return null;
      const u = (f * dot(v, right)) / d, t = (f * dot(v, downward)) / d;
      return { x: w / 2 + u * cr - t * sr, y: h / 2 + u * sr + t * cr };
    },
    ground: (px: number, py: number): Pt | null => {
      const a = px - w / 2, b = py - h / 2;
      const u = (a * cr + b * sr) / f, t = (-a * sr + b * cr) / f;
      const rz = ahead[2] + u * right[2] + t * downward[2];
      if (rz >= -1e-3) return null;
      const k = -eye[2] / rz;
      return { x: eye[0] + k * (ahead[0] + u * right[0] + t * downward[0]), y: eye[1] + k * (ahead[1] + u * right[1] + t * downward[1]) };
    },
  };
}

const painted = (x: number, y: number): boolean => {
  const ax = Math.abs(x), ay = Math.abs(y);
  if (ay <= L + LINE && ax <= W2 + LINE) {
    if (Math.abs(ay - L) < LINE || Math.abs(ax - W2) < LINE || Math.abs(ax - W1) < LINE) return true;
    if (Math.abs(ay - S) < LINE && ax < W1) return true;
    if (ax < LINE && (ay < S || ay > L - 0.1)) return true;
  }
  return false;
};

interface Stripe {
  at: number;
  wide: number;
  slope: number;
}

interface Junk {
  x: number;
  y: number;
  a: number;
  len: number;
  v: number;
}

function inShadow(stripes: readonly Stripe[], g: Pt): boolean {
  for (let i = 0; i < stripes.length; i++) if (Math.abs(g.x + g.y * stripes[i].slope - stripes[i].at) < stripes[i].wide) return true;
  return false;
}

function withJunk(junk: readonly Junk[], px: number, py: number, value: number): number {
  let v = value;
  for (let i = 0; i < junk.length; i++) {
    const j = junk[i];
    const dx = px - j.x, dy = py - j.y, c = Math.cos(j.a), n = Math.sin(j.a);
    const along = dx * c + dy * n;
    if (along > 0 && along < j.len && Math.abs(dy * c - dx * n) < 0.8) v = j.v;
  }
  return v;
}

/** `SUB` × `SUB` samples per pixel: 4 for measuring, 2 is enough for quick tests. */
export function drawCourt(s: Scene, width = 320, height = 180, SUB = 4): { image: GreyImage; corners: Pt[] } {
  const rnd = random(s.seed);
  const cam = camera(s, width, height);
  const data = new Uint8Array(width * height);
  const stripes = Array.from({ length: s.shadows }, () => ({ at: rnd() * 24 - 12, wide: 0.1 + rnd() * 1.2, slope: rnd() * 2 - 1 }));
  const junk = Array.from({ length: s.clutter }, () => ({ x: rnd() * width, y: rnd() * height * 0.5, a: rnd() * Math.PI, len: 20 + rnd() * 120, v: 90 + rnd() * 140 }));
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      let sum = 0;
      for (let k = 0; k < SUB * SUB; k++) {
        const g = cam.ground(px + ((k % SUB) + 0.5) / SUB - 0.5, py + (Math.floor(k / SUB) + 0.5) / SUB - 0.5);
        const onCourt = g && Math.abs(g.x) < 9.5 && Math.abs(g.y) < 18;
        let v = onCourt ? (painted(g.x, g.y) ? s.paint : s.ground) : g ? s.ground * 0.7 : 150;
        if (onCourt && inShadow(stripes, g)) v *= 0.55;
        sum += v;
      }
      let v = sum / (SUB * SUB);
      v = withJunk(junk, px, py, v);
      data[py * width + px] = v;
    }
  }
  // The net band and posts hide part of the far court, as in real life.
  for (let i = 0; i <= 600; i++) {
    const x = -6.4 + (12.8 * i) / 600;
    for (let z = 0; z <= 0.95; z += 0.05) {
      const p = cam.project(x, 0, z);
      if (!p) continue;
      const q = Math.round(p.y) * width + Math.round(p.x);
      if (p.x < 0 || p.y < 0 || p.x >= width - 0.5 || p.y >= height - 0.5) continue;
      data[q] = z > 0.88 ? 225 : data[q] * 0.75;
    }
  }
  for (let i = 0; i < data.length; i++) {
    const n = (rnd() + rnd() + rnd() - 1.5) * s.noise;
    data[i] = Math.max(0, Math.min(255, data[i] + n));
  }
  const corners = [[-W2, -L], [W2, -L], [W2, L], [-W2, L]].map(([x, y]) => {
    const p = cam.project(x, y);
    return p ? { x: p.x / width, y: p.y / height } : { x: Number.NaN, y: Number.NaN };
  });
  return { image: { width, height, data }, corners };
}

/** A random but realistic court, light and phone position. */
export function randomScene(seed: number): Scene {
  const r = random(seed);
  const between = (a: number, b: number): number => a + (b - a) * r();
  const up = between(1.5, 4.5);
  const back = between(3, 9);
  return {
    back,
    up,
    side: between(-2.5, 2.5),
    fov: r() < 0.5 ? 65 : 104,
    pan: between(-8, 8),
    down: between(4, 16),
    roll: between(-5, 5),
    ground: between(60, 130),
    paint: between(185, 250),
    noise: between(4, 28),
    shadows: Math.floor(between(0, 5)),
    clutter: Math.floor(between(0, 12)),
    seed,
  };
}
