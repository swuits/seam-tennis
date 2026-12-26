/**
 * Review playback logic: the moments worth jumping to (points, shots, bounces), snapping a
 * scrub to them, and making sure rapid seeks end where the user last asked. Pure, no player.
 */
import { replay } from './scoring';
import { Match, Point, VideoSegment } from './types';
import { Clip, locate } from './video';
import { VisionResult } from './vision';

export type MomentKind = 'point' | 'shot' | 'bounce';

export interface Moment {
  kind: MomentKind;
  /** Match time, seconds. */
  t: number;
  /** For points: index in the match's point list. */
  pointIndex?: number;
}

/** The parts of a vision result that mark moments. */
export interface MomentSource {
  shots?: VisionResult['shots'];
  bounces: readonly { t: number }[];
}

/** Everything worth jumping to, in time order. Points without a time are left out. */
export function buildMoments(points: readonly Point[], vision: MomentSource | undefined): Moment[] {
  const starts = points.flatMap((p, pointIndex): Moment[] => (p.startT === undefined ? [] : [{ kind: 'point', t: p.startT, pointIndex }]));
  const shots = (vision?.shots ?? []).map((s): Moment => ({ kind: 'shot', t: s.t }));
  const bounces = (vision?.bounces ?? []).map((b): Moment => ({ kind: 'bounce', t: b.t }));
  return [...starts, ...shots, ...bounces].sort((a, b) => a.t - b.t);
}

/** Two times closer than this are the same frame. */
const SAME_MOMENT_SEC = 0.02;

/**
 * The next (1) or previous (-1) moment of a kind. `graceSec` applies going back: while playing,
 * "previous" just after a moment should reach the one before it, not restart the same one.
 */
export function neighbour(moments: readonly Moment[], t: number, dir: 1 | -1, kind: MomentKind, graceSec = 0): Moment | null {
  const list = moments.filter((m) => m.kind === kind);
  if (dir === 1) return list.find((m) => m.t > t + SAME_MOMENT_SEC) ?? null;
  const before = list.filter((m) => m.t < t - Math.max(SAME_MOMENT_SEC, graceSec));
  return before[before.length - 1] ?? null;
}

/** Pull a scrub onto the nearest moment when it is within `toleranceSec`. */
export function snapTime(moments: readonly Moment[], t: number, toleranceSec: number): number {
  const best = moments.reduce<Moment | null>((acc, m) => (!acc || Math.abs(m.t - t) < Math.abs(acc.t - t) ? m : acc), null);
  return best && Math.abs(best.t - t) <= toleranceSec ? best.t : t;
}

/** Position on the timeline, 0..1. */
export function timelineFraction(t: number, duration: number): number {
  return duration > 0 ? Math.min(1, Math.max(0, t / duration)) : 0;
}

/** The part of the recording that plays after `current`, or null at the end. */
export function nextSegment(segments: readonly VideoSegment[], current: VideoSegment): VideoSegment | null {
  return segments.reduce<VideoSegment | null>((acc, s) => (s.offset > current.offset && (!acc || s.offset < acc.offset) ? s : acc), null);
}

/**
 * Wrap an async seek so only one runs at a time and the newest request wins. Requests replaced
 * while waiting are dropped (their promise resolves); a scrub fires dozens a second.
 */
export function latestSeek<T>(seek: (target: T) => Promise<void>): (target: T) => Promise<void> {
  let running = false;
  let waiting: { target: T; resolve: () => void; reject: (e: unknown) => void } | null = null;

  const start = async (target: T): Promise<void> => {
    running = true;
    try {
      await seek(target);
    } finally {
      running = false;
      const next = waiting;
      waiting = null;
      if (next) start(next.target).then(next.resolve, next.reject);
    }
  };

  return (target) => {
    if (!running) return start(target);
    waiting?.resolve();
    return new Promise<void>((resolve, reject) => {
      waiting = { target, resolve, reject };
    });
  };
}

/**
 * How close to the end of a part playback must be before the next part's start is prepared.
 * Loading takes about half a second when streaming; any earlier only slows down "next point".
 */
export const BOUNDARY_SOON_SEC = 4;

export interface PredictInput {
  /** Current match time. */
  t: number;
  segments: readonly VideoSegment[];
  /** Match times the "next point" button would go to, ascending. */
  jumps: readonly number[];
  /** Clips played when dead time is skipped. */
  clips: readonly Clip[];
  skipDead: boolean;
}

/**
 * The match time playback will most likely need next, so it can be loaded ahead of time: the
 * next part if playback is about to run into it, otherwise the next point.
 */
export function predictNext({ t, segments, jumps, clips, skipDead }: PredictInput): number | null {
  const here = locate(segments, t)?.segment;
  const following = here ? nextSegment(segments, here) : null;
  if (following && following.offset - t <= BOUNDARY_SOON_SEC) {
    const clip = clips.find((c) => t >= c.start && t <= c.end);
    if (!skipDead || !clip || clip.end >= following.offset) return following.offset;
  }
  return jumps.find((j) => j > t + SAME_MOMENT_SEC) ?? null;
}

export interface RallyWindow {
  start: number;
  end: number;
  pointIndex: number;
}

const WINDOW_BEFORE_SEC = 1;
const WINDOW_AFTER_SEC = 1.5;

/** The stretch of video around the point being watched (or the last one played), for close-up scrubbing. */
export function rallyWindow(points: readonly Point[], t: number): RallyWindow | null {
  const windows = points.flatMap((p, pointIndex): RallyWindow[] =>
    p.startT === undefined || p.endT === undefined ? [] : [{ start: Math.max(0, p.startT - WINDOW_BEFORE_SEC), end: p.endT + WINDOW_AFTER_SEC, pointIndex }],
  );
  const started = windows.filter((w) => w.start <= t);
  return started[started.length - 1] ?? windows[0] ?? null;
}

/** Index of the point being played at `t`, counting the moment around it. Null between points. */
export function pointAt(points: readonly Point[], t: number): number | null {
  const i = points.findIndex((p) => p.startT !== undefined && p.endT !== undefined && t >= p.startT - WINDOW_BEFORE_SEC && t <= p.endT + WINDOW_AFTER_SEC);
  return i < 0 ? null : i;
}

/** Which point a moment belongs to, for labelling a note: "Point 12 · 30–40". Null between points. */
export function momentLabel(match: Pick<Match, 'format' | 'firstServer' | 'points'>, t: number): string | null {
  const i = pointAt(match.points, t);
  if (i === null) return null;
  const score = replay(match.format, match.firstServer, match.points).contexts[i]?.scoreBefore;
  return `Point ${i + 1}${score ? ` · ${score}` : ''}`;
}
