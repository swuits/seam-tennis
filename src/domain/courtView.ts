/**
 * What a phone behind the baseline sees: a pinhole camera looking down a full-size court.
 * Drives the placement step of the welcome, where raising the phone opens the far court up.
 * Metres; the camera is `SETBACK` behind the near baseline, on the centre line.
 */

export const VIEW = { width: 320, height: 180 } as const;
export const MIN_HEIGHT = 0.3;
export const MAX_HEIGHT = 3.2;

const SETBACK = 9;
const LENGTH = 23.77;
const NET = LENGTH / 2;
const SERVICE = 6.4;
const DOUBLES = 10.97 / 2;
const SINGLES = 8.23 / 2;
const NET_HEIGHT = 0.914;
const POST_X = DOUBLES + 0.914;
const POST_HEIGHT = 1.07;
/** 70° across: wide enough to see the near baseline from corner to corner. */
const FOCAL = VIEW.width / 2 / Math.tan((35 * Math.PI) / 180);
/** The near baseline always sits this far down the frame, as if you had aimed the phone. */
const BASELINE_Y = 0.36 * VIEW.height;

export interface Spot {
  x: number;
  y: number;
}

/** Projects a court point (x across, y up, z from the near baseline) into the frame. */
export function project(x: number, y: number, z: number, height: number): Spot {
  'worklet';
  const pitch = Math.atan(height / SETBACK) - Math.atan(BASELINE_Y / FOCAL);
  const far = z + SETBACK;
  const drop = height - y;
  const depth = far * Math.cos(pitch) + drop * Math.sin(pitch);
  const down = drop * Math.cos(pitch) - far * Math.sin(pitch);
  return { x: VIEW.width / 2 + (FOCAL * x) / depth, y: VIEW.height / 2 + (FOCAL * down) / depth };
}

const line = (points: Spot[]): string => {
  'worklet';
  return points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('');
};

export function courtPaths(h: number): { surface: string; lines: string; net: string; tape: string; horizon: number } {
  'worklet';
  const g = (x: number, z: number): Spot => project(x, 0, z, h);
  const corners = [g(-DOUBLES, 0), g(-DOUBLES, LENGTH), g(DOUBLES, LENGTH), g(DOUBLES, 0)];
  const near = NET - SERVICE;
  const away = NET + SERVICE;
  const tape = [project(-POST_X, POST_HEIGHT, NET, h), project(0, NET_HEIGHT, NET, h), project(POST_X, POST_HEIGHT, NET, h)];
  return {
    surface: `${line(corners)}Z`,
    lines: [
      `${line(corners)}Z`,
      line([g(-SINGLES, 0), g(-SINGLES, LENGTH)]),
      line([g(SINGLES, 0), g(SINGLES, LENGTH)]),
      line([g(-SINGLES, near), g(SINGLES, near)]),
      line([g(-SINGLES, away), g(SINGLES, away)]),
      line([g(0, near), g(0, away)]),
    ].join(''),
    net: `${line([...tape, g(POST_X, NET), g(-POST_X, NET)])}Z`,
    tape: line(tape),
    horizon: project(0, h, 1e5, h).y,
  };
}

/** How much of the frame's height the far half of the court fills (0–1). */
export function farCourtShare(h: number): number {
  'worklet';
  return (project(0, 0, NET, h).y - project(0, 0, LENGTH, h).y) / VIEW.height;
}

export type Framing = 'low' | 'better' | 'good';

/** The height from which the far baseline shows above the net tape (similar triangles): about 2.5 m. */
export const CLEAR_HEIGHT = (NET_HEIGHT * (LENGTH + SETBACK)) / (LENGTH - NET);

/** `good` once the far baseline clears the net; `better` from two thirds of the way there. */
export function framing(h: number): Framing {
  'worklet';
  if (h >= CLEAR_HEIGHT) return 'good';
  return h >= (CLEAR_HEIGHT * 2) / 3 ? 'better' : 'low';
}

/** Past either end the phone follows the finger less and less, instead of stopping dead. */
export function rubberBand(h: number): number {
  'worklet';
  const give = (over: number): number => (over * 0.55) / (1 + 0.55 * over);
  if (h < MIN_HEIGHT) return MIN_HEIGHT - give(MIN_HEIGHT - h) * 0.4;
  if (h > MAX_HEIGHT) return MAX_HEIGHT + give(h - MAX_HEIGHT) * 0.6;
  return h;
}
