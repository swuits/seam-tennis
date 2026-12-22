/**
 * Point segmentation: turns a list of ball-strike times into points.
 *
 * Tennis has a strong rhythm we can lean on:
 *   - shots inside a rally are 0.7 to 3 s apart,
 *   - a missed first serve is a lone strike followed by a second serve within ~5-12 s,
 *   - between points players take 15-25 s.
 * So: group strikes separated by less than `maxShotGapSec`; a lone strike followed
 * quickly by another group is a first-serve fault and joins that point; a rally ends
 * once the court has been quiet for `maxShotGapSec`.
 */

export interface PointOptions {
  /** Longest pause between two shots of the same rally. */
  maxShotGapSec: number;
  /** A lone strike followed by a rally within this window is a first-serve fault. */
  faultMergeSec: number;
  /** Groups with fewer strikes than this are ignored (unless merged as a fault). */
  minHits: number;
  /** Video kept before the first strike. */
  preRollSec: number;
  /** Video kept after the last strike. */
  postRollSec: number;
}

export const DEFAULT_POINT_OPTIONS: PointOptions = {
  maxShotGapSec: 4,
  faultMergeSec: 12,
  minHits: 2,
  preRollSec: 1.5,
  postRollSec: 2,
};

export interface DetectedPoint {
  startT: number;
  endT: number;
  /** Strikes heard in the point (serve, return, rally shots, bounces). */
  hits: number;
  /** Rough shot count estimate (strikes include bounces, so roughly half). */
  rallyEstimate: number;
  /** 0..1, grows with the number of strikes heard. */
  confidence: number;
  /** A first-serve fault was folded into this point. */
  hadFault: boolean;
}

function group(hits: readonly number[], maxGap: number): number[][] {
  const groups: number[][] = [];
  [...hits].sort((a, b) => a - b).forEach((t) => {
    const current = groups[groups.length - 1];
    if (current && t - current[current.length - 1] <= maxGap) current.push(t);
    else groups.push([t]);
  });
  return groups;
}

const toPoint = (strikes: readonly number[], hadFault: boolean, opts: PointOptions): DetectedPoint => {
  const hits = strikes.length;
  return {
    startT: Math.max(0, strikes[0] - opts.preRollSec),
    endT: strikes[strikes.length - 1] + opts.postRollSec,
    hits,
    rallyEstimate: Math.max(1, Math.round(hits / 2)),
    confidence: Math.min(1, hits / 6),
    hadFault,
  };
};

export function segmentPoints(hits: readonly number[], options: Partial<PointOptions> = {}): DetectedPoint[] {
  const opts = { ...DEFAULT_POINT_OPTIONS, ...options };
  const groups = group(hits, opts.maxShotGapSec);
  const points: DetectedPoint[] = [];
  let pendingFault: number[] | null = null;

  groups.forEach((g, i) => {
    const next = groups[i + 1];
    if (pendingFault) {
      const merged = [...pendingFault, ...g];
      pendingFault = null;
      if (merged.length >= opts.minHits) points.push(toPoint(merged, true, opts));
      return;
    }
    if (g.length < opts.minHits) {
      const isFault = next !== undefined && next[0] - g[g.length - 1] <= opts.faultMergeSec;
      if (isFault) pendingFault = g;
      return;
    }
    points.push(toPoint(g, false, opts));
  });
  return points;
}

export type LiveEvent =
  | { type: 'rallyStart'; t: number }
  | { type: 'pointEnd'; point: DetectedPoint };

/**
 * Incremental version for live recording. Call `strike(t)` when a hit is heard and
 * `tick(t)` regularly (e.g. every 250 ms). Emits `pointEnd` once the court has been
 * quiet for `maxShotGapSec` after a real rally.
 */
export class LivePointDetector {
  private readonly opts: PointOptions;
  private strikes: number[] = [];
  private faultStrikes: number[] = [];
  private faultAt: number | null = null;

  constructor(options: Partial<PointOptions> = {}) {
    this.opts = { ...DEFAULT_POINT_OPTIONS, ...options };
  }

  get inRally(): boolean {
    return this.strikes.length > 0;
  }

  strike(t: number): LiveEvent[] {
    const events: LiveEvent[] = [];
    if (this.strikes.length === 0) {
      if (this.faultAt === null) events.push({ type: 'rallyStart', t });
    }
    this.strikes.push(t);
    return events;
  }

  tick(t: number): LiveEvent[] {
    if (this.faultAt !== null && this.strikes.length === 0 && t - this.faultAt > this.opts.faultMergeSec) {
      // The lone strike never turned into a point: probably noise from another court.
      this.faultAt = null;
      this.faultStrikes = [];
    }
    if (this.strikes.length === 0) return [];
    const last = this.strikes[this.strikes.length - 1];
    if (t - last <= this.opts.maxShotGapSec) return [];

    const group = this.strikes;
    this.strikes = [];
    if (group.length < this.opts.minHits && this.faultStrikes.length === 0) {
      this.faultStrikes = group;
      this.faultAt = last;
      return [];
    }
    const hadFault = this.faultStrikes.length > 0;
    const all = [...this.faultStrikes, ...group];
    this.faultStrikes = [];
    this.faultAt = null;
    if (all.length < this.opts.minHits) return [];
    return [{ type: 'pointEnd', point: toPoint(all, hadFault, this.opts) }];
  }

  reset(): void {
    this.strikes = [];
    this.faultStrikes = [];
    this.faultAt = null;
  }
}
