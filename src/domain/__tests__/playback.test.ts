import { buildMoments, latestSeek, momentLabel, neighbour, nextSegment, predictNext, rallyWindow, snapTime, timelineFraction } from '../playback';
import { DEFAULT_FORMAT, Point, VideoSegment } from '../types';

const point = (id: string, startT?: number, endT?: number): Point => ({ id, winner: 'me', startT, endT });
const seg = (index: number, offset: number, duration?: number): VideoSegment => ({ index, offset, duration, uri: `file:///${index}.mp4` });

describe('buildMoments', () => {
  test('merges point starts, shots and bounces in time order', () => {
    const m = buildMoments([point('a', 10, 20), point('untimed')], { shots: [{ t: 12, side: 'near' }], bounces: [{ t: 11 }] });
    expect(m).toEqual([
      { kind: 'point', t: 10, pointIndex: 0 },
      { kind: 'bounce', t: 11 },
      { kind: 'shot', t: 12 },
    ]);
  });

  test('works before any video analysis exists', () => {
    expect(buildMoments([point('a', 3, 5)], undefined)).toEqual([{ kind: 'point', t: 3, pointIndex: 0 }]);
  });
});

describe('neighbour', () => {
  const moments = buildMoments([point('a', 10, 20), point('b', 30, 40)], { shots: [{ t: 12, side: null }, { t: 14, side: null }], bounces: [] });

  test('finds the next and previous moment of one kind', () => {
    expect(neighbour(moments, 12, 1, 'shot')?.t).toBe(14);
    expect(neighbour(moments, 14, -1, 'shot')?.t).toBe(12);
    expect(neighbour(moments, 14, 1, 'point')?.t).toBe(30);
  });

  test('is null past either end', () => {
    expect(neighbour(moments, 14, 1, 'shot')).toBeNull();
    expect(neighbour(moments, 12, -1, 'shot')).toBeNull();
  });

  test('going back while playing just after a moment skips to the one before it', () => {
    expect(neighbour(moments, 14.3, -1, 'shot', 0.5)?.t).toBe(12);
  });
});

describe('snapTime', () => {
  const moments = buildMoments([point('a', 10, 20)], { shots: [{ t: 12, side: null }], bounces: [] });

  test('snaps to the nearest moment inside the tolerance, otherwise stays put', () => {
    expect(snapTime(moments, 11.8, 0.5)).toBe(12);
    expect(snapTime(moments, 11, 0.5)).toBe(11);
  });
});

describe('timelineFraction', () => {
  test('is clamped to the track, and 0 when the duration is unknown', () => {
    expect(timelineFraction(30, 120)).toBe(0.25);
    expect(timelineFraction(500, 120)).toBe(1);
    expect(timelineFraction(-4, 120)).toBe(0);
    expect(timelineFraction(4, 0)).toBe(0);
  });
});

describe('nextSegment', () => {
  test('returns the following part by offset, whatever the input order', () => {
    const parts = [seg(2, 120, 60), seg(0, 0, 60), seg(1, 60, 60)];
    expect(nextSegment(parts, parts[1])?.index).toBe(1);
    expect(nextSegment(parts, parts[0])).toBeNull();
  });
});

describe('latestSeek', () => {
  /** A seek we finish by hand, to control ordering. */
  const harness = () => {
    const started: number[] = [];
    const finish: (() => void)[] = [];
    const run = latestSeek<number>((x) => {
      started.push(x);
      return new Promise<void>((resolve) => finish.push(resolve));
    });
    return { started, finish, run };
  };
  const tick = () => new Promise((r) => setImmediate(r));

  test('never overlaps seeks, and drops all but the newest while one is running', async () => {
    const h = harness();
    const first = h.run(1);
    h.run(2);
    const last = h.run(3);
    expect(h.started).toEqual([1]);
    h.finish[0]();
    await tick();
    expect(h.started).toEqual([1, 3]);
    h.finish[1]();
    await Promise.all([first, last]);
    expect(h.started).toEqual([1, 3]);
  });

  test('a failed seek reports its error and does not block the next one', async () => {
    let n = 0;
    const run = latestSeek<number>(async () => {
      n += 1;
      if (n === 1) throw new Error('gone');
    });
    await expect(run(1)).rejects.toThrow('gone');
    await expect(run(2)).resolves.toBeUndefined();
  });
});

describe('predictNext', () => {
  const segments = [seg(0, 0, 60), seg(1, 60, 60)];
  const base = { segments, jumps: [4, 30, 80], clips: [], skipDead: false };

  test('is the next point, so pressing Next is instant', () => {
    expect(predictNext({ ...base, t: 10 })).toBe(30);
    expect(predictNext({ ...base, t: 35 })).toBe(80);
  });

  test('is the start of the next part when playback is about to run into it', () => {
    expect(predictNext({ ...base, t: 57 })).toBe(60);
    expect(predictNext({ ...base, t: 50 })).toBe(80);
  });

  test('ignores the part boundary when dead time will be skipped before reaching it', () => {
    const clips = [{ start: 50, end: 57, points: [0] }, { start: 80, end: 90, points: [1] }];
    expect(predictNext({ ...base, clips, skipDead: true, t: 56.5 })).toBe(80);
  });

  test('still prepares the next part when the rally itself crosses the boundary', () => {
    const clips = [{ start: 50, end: 66, points: [0] }];
    expect(predictNext({ ...base, clips, skipDead: true, t: 57 })).toBe(60);
  });

  test('is null when nothing is left', () => {
    expect(predictNext({ ...base, t: 100 })).toBeNull();
  });
});

describe('rallyWindow', () => {
  const points = [point('a', 10, 20), point('untimed'), point('b', 40, 45)];

  test('frames the point being watched', () => {
    expect(rallyWindow(points, 12)).toEqual({ start: 9, end: 21.5, pointIndex: 0 });
  });

  test('between points, keeps the one that just ended', () => {
    expect(rallyWindow(points, 30)?.pointIndex).toBe(0);
  });

  test('before the first point, frames the first; without timed points there is none', () => {
    expect(rallyWindow(points, 0)?.pointIndex).toBe(0);
    expect(rallyWindow([point('x')], 0)).toBeNull();
  });
});

describe('momentLabel', () => {
  const match = { format: DEFAULT_FORMAT, firstServer: 'me' as const, points: [point('a', 10, 20), point('b', 30, 40)] };

  test('names the point and the score it was played at', () => {
    expect(momentLabel(match, 35)).toMatch(/^Point 2 · 15.0$/);
  });
  test('covers the moment just before the serve and just after the point', () => {
    expect(momentLabel(match, 29.5)).toMatch(/^Point 2/);
    expect(momentLabel(match, 21)).toMatch(/^Point 1/);
  });
  test('says nothing between points', () => {
    expect(momentLabel(match, 25)).toBeNull();
  });
});
