import { computeEnvelope, detectHits, StreamingHitDetector } from '../detection/hits';
import { LivePointDetector, LiveEvent, segmentPoints } from '../detection/points';

const SR = 8000;

/** Deterministic pseudo-random noise so tests never flake. */
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296 - 0.5;
  };
}

/** Court-like audio: low background noise plus sharp decaying "pock" transients. */
function synth(durationSec: number, strikes: number[], noise = 0.01): Float32Array {
  const out = new Float32Array(Math.round(durationSec * SR));
  const r = rng(42);
  for (let i = 0; i < out.length; i++) out[i] = r() * noise;
  strikes.forEach((t) => {
    const start = Math.round(t * SR);
    for (let i = 0; i < SR * 0.03 && start + i < out.length; i++) {
      out[start + i] += Math.sin(i * 1.7) * 0.8 * Math.exp(-i / (SR * 0.004));
    }
  });
  return out;
}

const rally = (start: number, shots: number, gap = 1.3): number[] =>
  Array.from({ length: shots }, (_, i) => start + i * gap);

describe('hit detection', () => {
  test('finds each strike within 20 ms and ignores background noise', () => {
    const strikes = [1, 2.2, 3.5, 4.6, 10, 11.4];
    const hits = detectHits(computeEnvelope(synth(14, strikes), SR));
    expect(hits).toHaveLength(strikes.length);
    hits.forEach((h, i) => expect(Math.abs(h - strikes[i])).toBeLessThan(0.02));
  });

  test('pure noise produces no hits', () => {
    expect(detectHits(computeEnvelope(synth(10, []), SR))).toEqual([]);
  });

  test('empty audio is safe', () => {
    const env = computeEnvelope(new Float32Array(0), SR);
    expect(env.values.length).toBe(0);
    expect(detectHits(env)).toEqual([]);
  });

  test('two strikes inside the refractory window count once', () => {
    const hits = detectHits(computeEnvelope(synth(4, [1, 1.1]), SR));
    expect(hits).toHaveLength(1);
  });

  test('streaming detector agrees with the offline detector', () => {
    const strikes = [2, 3.3, 4.4, 9];
    const env = computeEnvelope(synth(12, strikes), SR);
    const live = new StreamingHitDetector({}, env.hopSec);
    const found: number[] = [];
    env.values.forEach((v, i) => {
      if (live.push(i * env.hopSec, v)) found.push(i * env.hopSec);
    });
    expect(found).toHaveLength(strikes.length);
    found.forEach((h, i) => expect(Math.abs(h - strikes[i])).toBeLessThan(0.03));
  });
});

describe('point segmentation', () => {
  test('splits rallies separated by the between-point break', () => {
    const hits = [...rally(5, 6), ...rally(35, 4), ...rally(60, 9)];
    const points = segmentPoints(hits);
    expect(points).toHaveLength(3);
    expect(points[0]).toMatchObject({ hits: 6, rallyEstimate: 3, hadFault: false });
    expect(points[0].startT).toBeCloseTo(3.5);
    expect(points[0].endT).toBeCloseTo(5 + 5 * 1.3 + 2);
    expect(points[2].confidence).toBe(1);
  });

  test('folds a first-serve fault into the following point', () => {
    const hits = [10, ...rally(17, 4)];
    const points = segmentPoints(hits);
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ hadFault: true, hits: 5 });
    expect(points[0].startT).toBeCloseTo(8.5);
  });

  test('drops an isolated stray strike', () => {
    expect(segmentPoints([3, ...rally(40, 3)])).toHaveLength(1);
    expect(segmentPoints([3])).toHaveLength(0);
  });

  test('a lob with a long pause stays in one rally', () => {
    expect(segmentPoints([0, 1.2, 4.9, 6.1])).toHaveLength(1);
  });

  test('handles unsorted input', () => {
    expect(segmentPoints([7.6, 5, 6.3])).toHaveLength(1);
  });
});

describe('live point detector', () => {
  const drive = (strikes: number[], until: number): LiveEvent[] => {
    const d = new LivePointDetector();
    const events: LiveEvent[] = [];
    const sorted = [...strikes].sort((a, b) => a - b);
    let k = 0;
    for (let t = 0; t <= until; t = Math.round((t + 0.25) * 100) / 100) {
      while (k < sorted.length && sorted[k] <= t) events.push(...d.strike(sorted[k++]));
      events.push(...d.tick(t));
    }
    return events;
  };

  test('emits rally start and point end after the court goes quiet', () => {
    const events = drive(rally(5, 5), 20);
    expect(events.map((e) => e.type)).toEqual(['rallyStart', 'pointEnd']);
    const end = events[1];
    if (end.type !== 'pointEnd') throw new Error('expected pointEnd');
    expect(end.point.hits).toBe(5);
  });

  test('a fault then second serve rally is one point', () => {
    const events = drive([2, ...rally(10, 3)], 30);
    const ends = events.filter((e) => e.type === 'pointEnd');
    expect(ends).toHaveLength(1);
    if (ends[0].type !== 'pointEnd') throw new Error('expected pointEnd');
    expect(ends[0].point.hadFault).toBe(true);
    expect(events.filter((e) => e.type === 'rallyStart')).toHaveLength(1);
  });

  test('a stray strike expires without producing a point', () => {
    const d = new LivePointDetector();
    d.strike(1);
    expect(d.inRally).toBe(true);
    expect(d.tick(6)).toEqual([]);
    expect(d.tick(30)).toEqual([]);
    expect(d.strike(31)).toEqual([{ type: 'rallyStart', t: 31 }]);
    d.reset();
    expect(d.inRally).toBe(false);
  });
});
