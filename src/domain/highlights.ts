/** Which points are worth showing someone, why, and which of them fit in a clip. Pure. */
import { replay } from './scoring';
import { Match, Point, Side } from './types';

export type HighlightReason = 'matchPoint' | 'setPoint' | 'breakPoint' | 'ace' | 'winner' | 'longRally';

export interface Highlight {
  pointIndex: number;
  winner: Side;
  /** Clip to play, match time. */
  start: number;
  end: number;
  /** Strongest first. */
  reasons: HighlightReason[];
  /** Only for ranking within one match. */
  score: number;
}

/** Judgement, not measurement: how much each reason counts when there isn't time for everything. */
const WEIGHT: Record<HighlightReason, number> = { matchPoint: 6, setPoint: 4, breakPoint: 2.5, ace: 2.5, winner: 2, longRally: 2 };
const LONG_RALLY_SHOTS = 9;
/** Below this, an automatic guess is marked "Check this" in the point list, so don't celebrate it. */
const SURE_CONFIDENCE = 0.6;
const PAD_BEFORE_SEC = 1;
const PAD_AFTER_SEC = 1.5;
const MAX_CLIP_SEC = 25;

export function findHighlights(match: Pick<Match, 'format' | 'firstServer' | 'points'>): Highlight[] {
  const { contexts } = replay(match.format, match.firstServer, match.points);
  const reasonsFor = (p: Point, i: number): HighlightReason[] => {
    const ctx = contexts[i];
    const trusted = !p.auto || p.auto.confidence >= SURE_CONFIDENCE;
    const reasons: (HighlightReason | false | undefined)[] = [
      // Only the biggest of the three: a match point is always a set point too.
      ctx?.matchPointFor ? 'matchPoint' : ctx?.setPointFor ? 'setPoint' : ctx?.isBreakPoint && 'breakPoint',
      trusted && p.outcome === 'ace' && 'ace',
      trusted && p.outcome === 'winner' && 'winner',
      (p.rallyLength ?? 0) >= LONG_RALLY_SHOTS && 'longRally',
    ];
    return reasons.filter((r): r is HighlightReason => Boolean(r)).sort((a, b) => WEIGHT[b] - WEIGHT[a]);
  };

  return match.points.flatMap((p, pointIndex): Highlight[] => {
    if (p.startT === undefined || p.endT === undefined) return [];
    const reasons = reasonsFor(p, pointIndex);
    if (reasons.length === 0) return [];
    const end = p.endT + PAD_AFTER_SEC;
    // A very long rally keeps its ending, which is what made it worth showing.
    const start = Math.max(0, p.startT - PAD_BEFORE_SEC, end - MAX_CLIP_SEC);
    return [{ pointIndex, winner: p.winner, start, end, reasons, score: reasons.reduce((s, r) => s + WEIGHT[r], 0) }];
  });
}

export interface PickOptions {
  /** Total length allowed, seconds. */
  maxSec?: number;
  /** Only points this player won. */
  side?: Side;
}

/** The best highlights that fit, in the order they were played. */
export function pickHighlights(highlights: readonly Highlight[], { maxSec = Infinity, side }: PickOptions = {}): Highlight[] {
  const ranked = highlights.filter((h) => !side || h.winner === side).sort((a, b) => b.score - a.score || a.start - b.start);
  const { picked } = ranked.reduce<{ picked: Highlight[]; used: number }>(
    (acc, h) => (acc.used + h.end - h.start <= maxSec ? { picked: [...acc.picked, h], used: acc.used + h.end - h.start } : acc),
    { picked: [], used: 0 },
  );
  return picked.sort((a, b) => a.start - b.start);
}
