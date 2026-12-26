/**
 * Turns what the camera and the motion sensor see into one clear instruction at a time:
 * is the whole court in view, and is the phone level and steady?
 */
import { CourtView } from './court';

export interface Motion {
  /** Gravity along the phone's own axes, in g: x across the short side, y up the long side, z out of the screen. */
  x: number;
  y: number;
  z: number;
}

export type FramingIssue = 'moving' | 'portrait' | 'tilted' | 'noCourt' | 'tooClose' | 'turnLeft' | 'turnRight' | 'tiltUp' | 'tiltDown' | 'tooFar';

export interface Framing {
  issue: FramingIssue | null;
  text: string;
}

/** Corners may touch the edge of the picture. */
const EDGE = 0.005;
/** The far baseline should span at least this share of the picture, or the ball is too small to follow. */
const MIN_FAR_WIDTH = 0.1;
const MAX_ROLL_DEG = 4;

const deg = (rad: number): number => (rad * 180) / Math.PI;

/** Degrees the phone is off level when filming sideways. */
export const rollOf = (m: Motion): number => Math.abs(deg(Math.atan2(m.y, Math.abs(m.x))));

export const isPortrait = (m: Motion): boolean => Math.abs(m.y) > Math.abs(m.x);

const SHAKE_G = 0.02;

/** Whether the phone is being held or knocked, from the last second or two of readings. */
export function isMoving(readings: readonly Motion[]): boolean {
  if (readings.length < 5) return false;
  const spread = (axis: keyof Motion): number => {
    const mean = readings.reduce((s, r) => s + r[axis], 0) / readings.length;
    return Math.sqrt(readings.reduce((s, r) => s + (r[axis] - mean) ** 2, 0) / readings.length);
  };
  return Math.hypot(spread('x'), spread('y'), spread('z')) > SHAKE_G;
}

/** Angle between two resting positions, degrees. Wind and footsteps stay well under 2°. */
export function movedBy(a: Motion, b: Motion): number {
  const size = Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z);
  return size ? deg(Math.acos(Math.min(1, Math.max(-1, (a.x * b.x + a.y * b.y + a.z * b.z) / size)))) : 0;
}

/** What, if anything, is wrong with where the court sits in the picture. */
export function courtIssue(view: CourtView): FramingIssue | null {
  const { corners } = view;
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const left = Math.max(0, EDGE - Math.min(...xs)), right = Math.max(0, Math.max(...xs) - 1 - EDGE);
  const top = Math.max(0, EDGE - Math.min(...ys)), bottom = Math.max(0, Math.max(...ys) - 1 - EDGE);
  // Too wide or too tall for the picture: aiming differently can't help.
  const wide = Math.max(...xs) - Math.min(...xs), tall = Math.max(...ys) - Math.min(...ys);
  if (wide > 1 || tall > 1) return 'tooClose';
  if (left || right || top || bottom) {
    if (Math.max(left, right) >= Math.max(top, bottom)) return left > right ? 'turnLeft' : 'turnRight';
    return top > bottom ? 'tiltUp' : 'tiltDown';
  }
  return Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y) < MIN_FAR_WIDTH ? 'tooFar' : null;
}

export interface FramingInput {
  /** undefined: not looked yet. null: looked and found no court. 'blind': this device can't look. */
  view: CourtView | null | undefined | 'blind';
  /** Recent motion readings, oldest first. Empty when the device has no sensor. */
  motion: readonly Motion[];
  /** The 0.5x lens exists and is not in use. */
  canZoomOut: boolean;
}

export function checkFraming({ view, motion, canZoomOut }: FramingInput): Framing {
  const now = motion[motion.length - 1];
  const say = (issue: FramingIssue | null, text: string): Framing => ({ issue, text });
  if (now && isPortrait(now)) return say('portrait', 'Turn the phone sideways to fit the court.');
  if (isMoving(motion)) return say('moving', 'Prop the phone up so it stays still.');
  if (now && rollOf(now) > MAX_ROLL_DEG) return say('tilted', `Level the phone. It’s tilted ${Math.round(rollOf(now))}°.`);
  if (view === 'blind') return say(null, 'Check that the whole court is in view.');
  if (view === undefined) return say('noCourt', 'Looking for the court…');
  if (view === null) return say('noCourt', 'Can’t see the court lines clearly. Film from behind the baseline, with the whole court in view.');
  const issue = courtIssue(view);
  switch (issue) {
    case 'tooClose':
      return say(issue, canZoomOut ? 'The court doesn’t fit. Switch to 0.5×.' : 'The court doesn’t fit. Move the phone back or higher.');
    case 'turnLeft':
      return say(issue, 'Turn the phone a little to the left.');
    case 'turnRight':
      return say(issue, 'Turn the phone a little to the right.');
    case 'tiltUp':
      return say(issue, 'Tilt the phone up a little.');
    case 'tiltDown':
      return say(issue, 'Tilt the phone down a little.');
    case 'tooFar':
      return say(issue, 'The far side looks small. Move closer if you can.');
    default:
      return say(null, 'Whole court in view.');
  }
}
