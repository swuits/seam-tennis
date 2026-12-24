/** What the review overlay draws at a given moment, worked out from a vision result. Pure. */
import { Match } from './types';
import { ballTrail, Call, rallyCall, shotsByPoint, VisionResult } from './vision';

export interface BounceMark {
  t: number;
  /** Normalised image position. */
  img: [number, number];
  call: Call;
  /** Distance inside (+) or outside (-) the line, metres. */
  marginM: number;
  kmh: number | null;
}

/**
 * Every bounce with its call. Bounces inside a scored point use the point's context, so a serve
 * is judged against the service box; anything else is judged as a rally ball.
 */
export function bounceMarks(match: Pick<Match, 'format' | 'firstServer' | 'points'>, vision: Pick<VisionResult, 'bounces' | 'shots'>): BounceMark[] {
  const inPoint = new Map(shotsByPoint(match, vision).flatMap((p) => p.bounces.map((b) => [b.t, b.call] as const)));
  return vision.bounces.map((b) => {
    const { call, marginM } = inPoint.get(b.t) ?? rallyCall(b.court[0], b.court[1]);
    return { t: b.t, img: b.img, call, marginM, kmh: b.speed?.kmh ?? null };
  });
}

/** Is the main court camera on? (Broadcasts cut away; the projected lines only fit that camera.) */
export function isCourtView(views: VisionResult['views'], t: number): boolean {
  return !views || views.some(([start, end]) => t >= start && t <= end);
}

export interface TrailLine {
  from: [number, number];
  to: [number, number];
  /** 1 at the ball, falling towards 0 at the end of the trail. */
  strength: number;
}

/** Samples further apart than this weren't tracked in between, so they aren't joined. */
const MAX_TRACK_GAP_SEC = 0.12;

export function trailLines(ball: VisionResult['ball'], t: number, trailSec: number): TrailLine[] {
  const samples = ballTrail(ball, t, trailSec);
  return samples.slice(1).flatMap((s, i): TrailLine[] => {
    const prev = samples[i];
    if (s[0] - prev[0] > MAX_TRACK_GAP_SEC) return [];
    return [{ from: [prev[1], prev[2]], to: [s[1], s[2]], strength: Math.max(0, 1 - (t - s[0]) / trailSec) }];
  });
}
