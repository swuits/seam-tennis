/**
 * Video helpers: mapping match time onto recorded segments, building highlight
 * reels from point timestamps, and estimating shot speed from two frames.
 */
import { Point, VideoSegment } from './types';

/** Recording is split into short segments so a crash never loses more than one. */
// 60 s keeps each part well under the 50 MB upload limit even at high iPhone bitrates.
export const SEGMENT_SECONDS = 60;

export interface SegmentLocation {
  segment: VideoSegment;
  /** Time inside the segment, seconds. */
  localT: number;
}

export function locate(segments: readonly VideoSegment[], t: number): SegmentLocation | null {
  if (segments.length === 0) return null;
  const sorted = [...segments].sort((a, b) => a.offset - b.offset);
  let found = sorted[0];
  for (const s of sorted) {
    if (s.offset <= t) found = s;
    else break;
  }
  const localT = Math.max(0, t - found.offset);
  const clamped = found.duration !== undefined ? Math.min(localT, found.duration) : localT;
  return { segment: found, localT: clamped };
}

export function totalDuration(segments: readonly VideoSegment[]): number {
  return segments.reduce((max, s) => Math.max(max, s.offset + (s.duration ?? 0)), 0);
}

export interface Clip {
  start: number;
  end: number;
  /** Indexes of points covered by this clip. */
  points: number[];
}

export interface ReelOptions {
  padBefore: number;
  padAfter: number;
  /** Only include points that pass this filter. */
  filter?: (p: Point, index: number) => boolean;
}

const DEFAULT_REEL: ReelOptions = { padBefore: 1, padAfter: 1.5 };

/** Clips for every timed point, merged when they overlap. Used for "skip dead time" playback. */
export function buildReel(points: readonly Point[], options: Partial<ReelOptions> = {}): Clip[] {
  const opts = { ...DEFAULT_REEL, ...options };
  const raw = points
    .map((p, i) => ({ p, i }))
    .filter(({ p, i }) => p.startT !== undefined && p.endT !== undefined && (!opts.filter || opts.filter(p, i)))
    .map(({ p, i }) => ({
      start: Math.max(0, (p.startT as number) - opts.padBefore),
      end: (p.endT as number) + opts.padAfter,
      points: [i],
    }))
    .sort((a, b) => a.start - b.start);

  return raw.reduce<Clip[]>((acc, clip) => {
    const last = acc[acc.length - 1];
    if (last && clip.start <= last.end) {
      return [...acc.slice(0, -1), { start: last.start, end: Math.max(last.end, clip.end), points: [...last.points, ...clip.points] }];
    }
    return [...acc, clip];
  }, []);
}

/**
 * Where playback should go next in reel mode: stays put inside a clip, jumps to the
 * next clip start in dead time, or returns null at the end of the reel.
 */
export function reelPosition(clips: readonly Clip[], t: number): number | null {
  for (const c of clips) {
    if (t < c.start) return c.start;
    if (t <= c.end) return t;
  }
  return null;
}

export function reelDuration(clips: readonly Clip[]): number {
  return clips.reduce((s, c) => s + (c.end - c.start), 0);
}

/** Court distances in metres (ITF). */
export const COURT = {
  baselineToNet: 11.885,
  serviceLineToNet: 6.4,
  length: 23.77,
  singlesWidth: 8.23,
} as const;

export type SpeedPreset = 'serve' | 'baselineToBaseline' | 'baselineToServiceLine' | 'volley';

/** Typical travel distance from contact to first bounce for each shot type. */
export const SPEED_PRESETS: Record<SpeedPreset, { label: string; distanceM: number; peakFactor: number }> = {
  // Serve from behind the centre mark to the service box, a slight diagonal.
  serve: { label: 'Serve (contact → bounce in box)', distanceM: 18.9, peakFactor: 1.2 },
  baselineToBaseline: { label: 'Groundstroke (deep, baseline to baseline)', distanceM: 22.5, peakFactor: 1.15 },
  baselineToServiceLine: { label: 'Groundstroke (mid-court bounce)', distanceM: 17.4, peakFactor: 1.15 },
  volley: { label: 'Volley (net to baseline)', distanceM: 10.5, peakFactor: 1.1 },
};

export interface SpeedEstimate {
  /** Average speed between the two frames. */
  avgKmh: number;
  avgMph: number;
  /** Estimated speed off the racket (balls slow down a lot from drag). */
  peakKmh: number;
  peakMph: number;
  /** +/- range from one frame of timing uncertainty at the given fps. */
  rangeMph: [number, number];
}

const KMH_TO_MPH = 0.621371;

export function estimateSpeed(distanceM: number, dtSec: number, fps = 30, peakFactor = 1.15): SpeedEstimate | null {
  if (!(distanceM > 0) || !(dtSec > 0)) return null;
  const avgMs = distanceM / dtSec;
  const avgKmh = avgMs * 3.6;
  const peakKmh = avgKmh * peakFactor;
  const frame = 1 / fps;
  const slow = (distanceM / (dtSec + frame)) * 3.6 * peakFactor * KMH_TO_MPH;
  const fast = dtSec > frame ? (distanceM / (dtSec - frame)) * 3.6 * peakFactor * KMH_TO_MPH : peakKmh * KMH_TO_MPH * 2;
  return {
    avgKmh,
    avgMph: avgKmh * KMH_TO_MPH,
    peakKmh,
    peakMph: peakKmh * KMH_TO_MPH,
    rangeMph: [slow, fast],
  };
}

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/* ------------------------------------------------------------------ Streaming long videos */

/**
 * Storage accepts at most 50 MB per file, so a long video (an imported match, or an old
 * recording made before 1-minute parts) is uploaded as raw byte chunks that the worker joins
 * back together. 45 MB leaves headroom under the limit.
 */
export const CHUNK_BYTES = 45 * 1024 * 1024;
/**
 * The phone never gets more than this many chunks ahead of the worker, which deletes each one
 * once it has it. Keeps a 2-hour match inside a few hundred MB of cloud storage.
 */
export const MAX_CHUNKS_AHEAD = 6;

export interface ByteRange {
  start: number;
  /** Exclusive. */
  end: number;
}

export function chunkRanges(size: number, chunk: number = CHUNK_BYTES): ByteRange[] {
  if (!(size > 0) || !(chunk > 0)) return [];
  const out: ByteRange[] = [];
  for (let start = 0; start < size; start += chunk) out.push({ start, end: Math.min(size, start + chunk) });
  return out;
}

/** Storage name of chunk `k` of a video stored at `base` (e.g. "uid/match/seg-0.mp4.part-003"). */
export const chunkPath = (base: string, k: number): string => `${base}.part-${String(k).padStart(3, '0')}`;
