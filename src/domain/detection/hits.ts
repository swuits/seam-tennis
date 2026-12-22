/**
 * Ball-strike detection from audio.
 *
 * A racket (or bounce) impact is a short, sharp broadband transient that stands
 * far above the court's background noise. We:
 *   1. high-pass the signal (first difference) so rumble, wind and voices weigh less,
 *   2. build a 10 ms peak envelope,
 *   3. compare each frame with an adaptive background (block medians + MAD),
 *   4. keep local maxima that clear the threshold, at least `minGapSec` apart.
 *
 * No ML model is needed, it runs in a few milliseconds per minute of audio and is
 * deterministic, which makes it easy to test and tune.
 */

export interface Envelope {
  /** Seconds per envelope frame. */
  hopSec: number;
  values: Float32Array;
}

export interface HitOptions {
  /** Half-width of the background window, seconds. */
  backgroundSec: number;
  /** Threshold = median + k * MAD. */
  k: number;
  /** Threshold is at least median * minRatio. */
  minRatio: number;
  /** Minimum time between two hits, seconds. */
  minGapSec: number;
  /** Absolute floor below which nothing counts (silence). */
  floor: number;
}

export const DEFAULT_HIT_OPTIONS: HitOptions = {
  backgroundSec: 2,
  k: 6,
  minRatio: 4,
  minGapSec: 0.25,
  floor: 0.01,
};

/** High-passed 10 ms peak envelope of mono PCM samples in [-1, 1]. */
export function computeEnvelope(samples: Float32Array, sampleRate: number, hopSec = 0.01): Envelope {
  const hop = Math.max(1, Math.round(sampleRate * hopSec));
  const frames = Math.floor(samples.length / hop);
  const values = new Float32Array(frames);
  let prev = samples.length ? samples[0] : 0;
  for (let f = 0; f < frames; f++) {
    let peak = 0;
    const start = f * hop;
    for (let i = start; i < start + hop; i++) {
      const x = samples[i];
      const d = Math.abs(x - prev);
      prev = x;
      if (d > peak) peak = d;
    }
    values[f] = peak;
  }
  return { hopSec: hop / sampleRate, values };
}

function median(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

interface BlockStats {
  med: number;
  mad: number;
}

/** Median and MAD for fixed one-second blocks (cheap enough for hour-long matches). */
function blockStats(values: Float32Array, blockLen: number): BlockStats[] {
  const out: BlockStats[] = [];
  for (let start = 0; start < values.length; start += blockLen) {
    const block = Array.from(values.subarray(start, Math.min(values.length, start + blockLen))).sort((a, b) => a - b);
    const med = median(block);
    const dev = block.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
    out.push({ med, mad: median(dev) });
  }
  return out;
}

export function thresholdFor(stats: readonly BlockStats[], opts: HitOptions): number {
  if (stats.length === 0) return opts.floor;
  const med = median(stats.map((s) => s.med).sort((a, b) => a - b));
  const mad = median(stats.map((s) => s.mad).sort((a, b) => a - b));
  return Math.max(opts.floor, med + opts.k * mad, med * opts.minRatio);
}

/** Times (seconds) of detected ball strikes. */
export function detectHits(env: Envelope, options: Partial<HitOptions> = {}): number[] {
  const opts = { ...DEFAULT_HIT_OPTIONS, ...options };
  const { values, hopSec } = env;
  if (values.length === 0) return [];
  const blockLen = Math.max(1, Math.round(1 / hopSec));
  const stats = blockStats(values, blockLen);
  const radius = Math.max(1, Math.round(opts.backgroundSec));
  const minGap = Math.max(1, Math.round(opts.minGapSec / hopSec));

  const hits: number[] = [];
  let lastFrame = -Infinity;
  let lastValue = 0;
  for (let f = 0; f < values.length; f++) {
    const v = values[f];
    const b = Math.floor(f / blockLen);
    const threshold = thresholdFor(stats.slice(Math.max(0, b - radius), b + radius + 1), opts);
    if (v < threshold) continue;
    const isPeak = (f === 0 || v >= values[f - 1]) && (f === values.length - 1 || v >= values[f + 1]);
    if (!isPeak) continue;
    if (f - lastFrame < minGap) {
      // Within the refractory window keep only the strongest frame.
      if (v > lastValue) {
        hits[hits.length - 1] = f * hopSec;
        lastFrame = f;
        lastValue = v;
      }
      continue;
    }
    hits.push(f * hopSec);
    lastFrame = f;
    lastValue = v;
  }
  return hits;
}

/**
 * Causal, incremental hit detector for live recording. Feed it one envelope value
 * at a time (for example the peak of a Web Audio analyser window every ~10 ms).
 */
export class StreamingHitDetector {
  private readonly opts: HitOptions;
  private readonly history: number[] = [];
  private readonly maxHistory: number;
  private lastHitT = -Infinity;
  private sortedCache: number[] | null = null;
  private pushesSinceSort = 0;

  constructor(options: Partial<HitOptions> = {}, frameSec = 0.01) {
    this.opts = { ...DEFAULT_HIT_OPTIONS, ...options };
    this.maxHistory = Math.max(50, Math.round((this.opts.backgroundSec * 2) / frameSec));
  }

  private background(): { med: number; mad: number } {
    // Re-sorting every frame is wasteful; refresh the background ~10x per second.
    if (!this.sortedCache || this.pushesSinceSort >= 10) {
      this.sortedCache = [...this.history].sort((a, b) => a - b);
      this.pushesSinceSort = 0;
    }
    const sorted = this.sortedCache;
    const med = median(sorted);
    const mad = median(sorted.map((v) => Math.abs(v - med)).sort((a, b) => a - b));
    return { med, mad };
  }

  /** Returns true when `value` at time `t` is a new ball strike. */
  push(t: number, value: number): boolean {
    const warm = this.history.length >= Math.min(this.maxHistory, 30);
    let isHit = false;
    if (warm) {
      const { med, mad } = this.background();
      const threshold = Math.max(this.opts.floor, med + this.opts.k * mad, med * this.opts.minRatio);
      if (value >= threshold && t - this.lastHitT >= this.opts.minGapSec) {
        this.lastHitT = t;
        isHit = true;
      }
    }
    // Hits are excluded from the background so a long rally does not raise the bar.
    if (!isHit) {
      this.history.push(value);
      if (this.history.length > this.maxHistory) this.history.shift();
      this.pushesSinceSort += 1;
    }
    return isHit;
  }
}
