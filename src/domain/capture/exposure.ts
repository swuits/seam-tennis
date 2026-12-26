/**
 * Exposure for tennis: a shutter fast enough to freeze the ball, with sensitivity (ISO) making up
 * the light. Phones do the opposite by default indoors, which smears the ball into a streak.
 *
 *  - Daylight: 1/1000 s or faster, a little darker than automatic so white lines and a yellow ball
 *    in full sun don't burn out.
 *  - Indoors or under floodlights: 1/120 s (1/100 s on 50 Hz mains), the fastest shutter that
 *    doesn't flicker or band under mains lighting.
 *
 * Runs every couple of seconds on the camera's own light meter, moving in small steps, so it
 * follows clouds and dusk without visible jumps. Pure: it only does the arithmetic.
 */

export interface LightMeter {
  iso: number;
  /** Shutter time, seconds. */
  duration: number;
  /** How far the picture is from the camera's target, in stops. Positive is too bright. */
  offset: number;
  minISO: number;
  maxISO: number;
  minDuration: number;
}

export interface ExposureSetting {
  iso: number;
  duration: number;
}

export type Light = 'daylight' | 'lamps';

const DAYLIGHT_SHUTTER = 1 / 1000;
const DAYLIGHT_BIAS = -0.4;
/** Daylight: a correct picture at 1/1000 s needs no more than this multiple of the lowest ISO. */
const DAYLIGHT_ISO_RATIO = 8;
/** Stay in the current mode until the light is clearly past the line, so dusk doesn't flip-flop. */
const SWITCH_MARGIN = 1.5;
/** Above this share of the ISO range the picture gets too noisy to be worth a faster shutter. */
const MAX_ISO_SHARE = 0.6;
/** Ignore differences smaller than this; never move further than this in one step. Stops. */
const DEAD_BAND = 0.2;
const MAX_STEP = 0.7;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Light the sensor needs (ISO × seconds) for a correct picture. Small means a bright scene. */
const needed = (m: LightMeter): number => m.iso * m.duration * 2 ** -m.offset;

export function readLight(m: LightMeter, previous?: Light): Light {
  const isoRatio = needed(m) / DAYLIGHT_SHUTTER / m.minISO;
  const limit = DAYLIGHT_ISO_RATIO * (previous === 'daylight' ? SWITCH_MARGIN : previous === 'lamps' ? 1 / SWITCH_MARGIN : 1);
  return isoRatio <= limit ? 'daylight' : 'lamps';
}

/** Split an exposure into shutter and ISO: preferred shutter first, then ISO, then bend the shutter. */
function split(total: number, shutter: number, m: LightMeter, fps: number): ExposureSetting {
  const slowest = 1 / fps;
  const wanted = clamp(shutter, m.minDuration, slowest);
  const isoCap = m.minISO + (m.maxISO - m.minISO) * MAX_ISO_SHARE;
  const iso = clamp(total / wanted, m.minISO, isoCap);
  const duration = clamp(total / iso, m.minDuration, slowest);
  // Shutter can't open any longer than one frame: use the rest of the ISO range.
  return { duration, iso: clamp(total / duration, m.minISO, m.maxISO) };
}

/** The next setting, or null when the current one is close enough to leave alone. */
export function nextExposure(m: LightMeter, options: { fps: number; mainsHz?: 50 | 60; light: Light; first?: boolean }): ExposureSetting | null {
  if (!(m.iso > 0 && m.duration > 0 && m.minISO > 0 && m.maxISO > m.minISO)) return null;
  const { fps, mainsHz = 60, light, first = false } = options;
  const bias = light === 'daylight' ? DAYLIGHT_BIAS : 0;
  const now = m.iso * m.duration;
  const off = Math.log2((needed(m) * 2 ** bias) / now);
  const shutter = light === 'daylight' ? DAYLIGHT_SHUTTER : 1 / (2 * mainsHz);
  const step = first ? off : clamp(off, -MAX_STEP, MAX_STEP);
  const next = split(now * 2 ** (Math.abs(off) < DEAD_BAND ? 0 : step), shutter, m, fps);
  const shutterMoved = Math.abs(Math.log2(next.duration / m.duration)) > DEAD_BAND;
  return Math.abs(off) < DEAD_BAND && !shutterMoved ? null : next;
}
