/**
 * What an exported video contains: which cuts, how each is framed, and what the caption says.
 * Pure. The renderers (browser, iPhone, Android) only carry the plan out, so they can't disagree
 * about content. See docs/PLAYBACK.md, "Exports".
 */
import { findHighlights, Highlight, HighlightReason, pickHighlights } from './highlights';
import { replay } from './scoring';
import { Match, VideoSegment } from './types';
import { buildReel, Clip, totalDuration } from './video';

export type PresetId = 'vertical' | 'youtube';
/** fit: the whole picture, with bars. fill: covers the frame and pans along `focus`. */
export type Framing = 'fit' | 'fill';

export interface Preset {
  label: string;
  width: number;
  height: number;
  maxSec: number;
  bitrate: number;
  captionStyle: CaptionStyle;
}

/** Sizes in output pixels. The caption is centred across the picture. */
export interface CaptionStyle {
  /** Middle of the caption, from the top. */
  centerY: number;
  titleSize: number;
  detailSize: number;
}

// The vertical caption sits clear of the buttons and text TikTok and Instagram lay over the bottom and right.
export const PRESETS: Record<PresetId, Preset> = {
  vertical: { label: 'TikTok & Reels', width: 1080, height: 1920, maxSec: 60, bitrate: 8_000_000, captionStyle: { centerY: 330, titleSize: 68, detailSize: 38 } },
  youtube: { label: 'YouTube', width: 1920, height: 1080, maxSec: 10 * 60, bitrate: 8_000_000, captionStyle: { centerY: 950, titleSize: 48, detailSize: 30 } },
};

export const REASON_LABEL: Record<HighlightReason, string> = {
  matchPoint: 'Match point',
  setPoint: 'Set point',
  breakPoint: 'Break point',
  ace: 'Ace',
  winner: 'Winner',
  longRally: 'Long rally',
};

export interface FocusKey {
  /** Seconds from the start of the cut. */
  t: number;
  /** Where to centre the frame, 0 (left) to 1 (right) of the source. */
  x: number;
}

export interface Cut {
  /** `index` of the recording part this comes from. */
  part: number;
  /** Seconds inside that part's file. */
  from: number;
  to: number;
  focus: FocusKey[];
  caption?: { title: string; detail: string };
}

export interface RenderPlan {
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  frame: Framing;
  captionStyle: CaptionStyle;
  /** Total length, seconds. */
  duration: number;
  cuts: Cut[];
}

const FPS = 30;
export const AUDIO_BITRATE = 128_000;
const round = (n: number): number => Math.round(n * 1000) / 1000;

export interface PartCut {
  part: number;
  from: number;
  to: number;
  /** Match time where this cut starts. */
  at: number;
}

/** Match time [start, end) as cuts of the files that hold it. Time nobody filmed is left out. */
export function splitAcrossParts(video: readonly VideoSegment[], start: number, end: number): PartCut[] {
  const sorted = [...video].sort((a, b) => a.offset - b.offset);
  return sorted.flatMap((s, i): PartCut[] => {
    const next = sorted[i + 1]?.offset ?? Infinity;
    const stop = Math.min(end, next, s.offset + (s.duration ?? Infinity));
    const at = Math.max(start, s.offset);
    return stop > at ? [{ part: s.index, from: round(at - s.offset), to: round(stop - s.offset), at: round(at) }] : [];
  });
}

const FOCUS_STEP_SEC = 0.5;
const FOCUS_WINDOW_SEC = 1;
/** Fastest pan, in picture widths per second. Quicker than this is unpleasant to watch. */
const MAX_PAN_PER_SEC = 0.3;

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/** A calm pan that follows the ball: median position around each moment, with a speed limit. */
export function focusPath(ball: readonly (readonly [number, number, number])[], start: number, end: number): FocusKey[] {
  const near = ball.filter(([t]) => t >= start - FOCUS_WINDOW_SEC && t <= end + FOCUS_WINDOW_SEC);
  if (near.length === 0) return [{ t: 0, x: 0.5 }];
  const steps = Math.ceil((end - start) / FOCUS_STEP_SEC);
  return Array.from({ length: steps + 1 }, (_, i) => Math.min(end - start, i * FOCUS_STEP_SEC)).reduce<FocusKey[]>((path, t) => {
    const last = path[path.length - 1];
    if (last && t <= last.t) return path;
    const xs = near.filter(([bt]) => Math.abs(bt - (start + t)) <= FOCUS_WINDOW_SEC).map(([, x]) => x);
    const want = xs.length ? median(xs) : (last?.x ?? 0.5);
    const reach = last ? (t - last.t) * MAX_PAN_PER_SEC : 1;
    const x = last ? last.x + Math.max(-reach, Math.min(reach, want - last.x)) : want;
    return [...path, { t, x }];
  }, []);
}

export function focusAt(path: readonly FocusKey[], t: number): number {
  const after = path.findIndex((k) => k.t >= t);
  if (after < 0) return path[path.length - 1]?.x ?? 0.5;
  if (after === 0) return path[0].x;
  const [a, b] = [path[after - 1], path[after]];
  return a.x + ((b.x - a.x) * (t - a.t)) / (b.t - a.t);
}

export interface Size {
  width: number;
  height: number;
}

/** Where the source picture is drawn in the output, in output pixels, from the top left. */
export function placeFrame(frame: Framing, source: Size, out: Size, focusX: number): Size & { x: number; y: number } {
  const ratios = [out.width / source.width, out.height / source.height];
  const scale = frame === 'fill' ? Math.max(...ratios) : Math.min(...ratios);
  const width = source.width * scale;
  const height = source.height * scale;
  const centred = (out.width - width) / 2;
  const x = width > out.width ? Math.min(0, Math.max(out.width - width, out.width / 2 - focusX * width)) : centred;
  return { x, y: (out.height - height) / 2, width, height };
}

export interface ExportOptions {
  preset: PresetId;
  frame: Framing;
  vision?: { ball: readonly (readonly [number, number, number])[] };
  captions?: boolean;
  /** Export just this point instead of the highlights. */
  pointIndex?: number;
}

interface Scene {
  start: number;
  end: number;
  caption: { title: string; detail: string };
}

function scenesFor(match: Match, options: ExportOptions): Scene[] {
  const { contexts } = replay(match.format, match.firstServer, match.points);
  const names = { me: match.myName, opp: match.opponentName };
  const detail = (i: number): string => [`${names.me} v ${names.opp}`, contexts[i]?.scoreBefore].filter(Boolean).join(' · ');
  const all = findHighlights(match);
  const title = (h: Highlight | undefined, i: number): string => (h ? h.reasons.map((r) => REASON_LABEL[r]).join(' · ') : `${names[match.points[i].winner]} wins the point`);

  if (options.pointIndex !== undefined) {
    const i = options.pointIndex;
    const [clip] = buildReel(match.points, { filter: (_, k) => k === i });
    return clip ? [{ start: clip.start, end: clip.end, caption: { title: title(all.find((h) => h.pointIndex === i), i), detail: detail(i) } }] : [];
  }
  return pickHighlights(all, { maxSec: PRESETS[options.preset].maxSec }).map((h) => ({ start: h.start, end: h.end, caption: { title: title(h, h.pointIndex), detail: detail(h.pointIndex) } }));
}

export function exportPlan(match: Match, options: ExportOptions): RenderPlan {
  const { width, height, bitrate, captionStyle } = PRESETS[options.preset];
  const scenes = scenesFor(match, options);
  const cuts = scenes.flatMap((s, i): Cut[] => {
    // Two quick points can share their run-up; show that moment once.
    const start = Math.max(s.start, scenes[i - 1]?.end ?? 0);
    return splitAcrossParts(match.video, start, s.end).map(({ part, from, to, at }) => ({
      part,
      from,
      to,
      focus: options.frame === 'fill' ? focusPath(options.vision?.ball ?? [], at, at + to - from) : [{ t: 0, x: 0.5 }],
      ...(options.captions === false ? {} : { caption: s.caption }),
    }));
  });
  return { width, height, fps: FPS, bitrate, frame: options.frame, captionStyle, duration: lengthOf(cuts), cuts };
}

const lengthOf = (cuts: readonly Cut[]): number => cuts.reduce((s, c) => s + c.to - c.from, 0);

/** One file of a coach's copy. It plays at `offset` on the match clock, like a recorded part. */
export interface CoachPart {
  index: number;
  offset: number;
  duration: number;
  plan: RenderPlan;
}

const COACH = { width: 1280, height: 720, bitrate: 2_000_000, captionStyle: { centerY: 0, titleSize: 0, detailSize: 0 } } as const;
/** About 32 MB at the bitrate above, well under the 50 MB upload limit. */
const COACH_PART_SEC = 120;
/** Points closer together than this share a file; the wait between them is worth less than a reload. */
const COACH_JOIN_SEC = 4;

/**
 * A small copy of a match for a coach: every point, without the waiting in between. For recordings
 * whose own files are too big to upload, such as an imported two-hour video.
 */
export function coachParts(match: Match): CoachPart[] {
  const reel = buildReel(match.points, { padBefore: 1 + COACH_JOIN_SEC / 2, padAfter: 1.5 + COACH_JOIN_SEC / 2 });
  const trimmed: Clip[] = reel.map((c) => ({ ...c, start: c.start === 0 ? firstStart(match, c) : c.start + COACH_JOIN_SEC / 2, end: c.end - COACH_JOIN_SEC / 2 }));
  const clips = trimmed.length ? trimmed : [{ start: 0, end: totalDuration(match.video), points: [] }];
  const pieces = clips.flatMap((c) =>
    splitAcrossParts(match.video, c.start, c.end).flatMap((cut) => {
      const n = Math.ceil((cut.to - cut.from) / COACH_PART_SEC);
      const each = (cut.to - cut.from) / n;
      return Array.from({ length: n }, (_, k) => ({ part: cut.part, from: cut.from + k * each, to: cut.from + (k + 1) * each, at: cut.at + k * each }));
    }),
  );
  return pieces.map((p, index) => {
    const cut: Cut = { part: p.part, from: p.from, to: p.to, focus: [{ t: 0, x: 0.5 }] };
    return { index, offset: p.at, duration: p.to - p.from, plan: { ...COACH, fps: FPS, frame: 'fit', duration: p.to - p.from, cuts: [cut] } };
  });
}

/** A clip that begins at 0 was cut off by the start of the recording, so work its start out again. */
const firstStart = (match: Match, clip: Clip): number => Math.max(0, Math.min(...clip.points.map((i) => match.points[i].startT ?? 0)) - 1);
