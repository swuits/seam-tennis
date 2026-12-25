import { coachParts, exportPlan, focusPath, focusAt, placeFrame, PRESETS, splitAcrossParts } from '../exportPlan';
import { DEFAULT_FORMAT, Match, Point, VideoSegment } from '../types';

const part = (index: number, offset: number, duration?: number): VideoSegment => ({ index, offset, duration, uri: `file:///${index}.mp4` });
const point = (id: string, startT: number, extra: Partial<Point> = {}): Point => ({ id, winner: 'me', startT, endT: startT + 5, ...extra });
const match = (points: Point[], video = [part(0, 0, 60), part(1, 60, 60)]): Match =>
  ({ id: 'm', format: DEFAULT_FORMAT, firstServer: 'me', myName: 'Kim', opponentName: 'Alex', points, video, comments: [], status: 'finished', createdAt: '', updatedAt: '' }) as unknown as Match;

describe('splitAcrossParts', () => {
  test('a clip inside one part keeps its place in that file', () => {
    expect(splitAcrossParts([part(0, 0, 60), part(1, 60, 60)], 70, 75)).toEqual([{ part: 1, from: 10, to: 15, at: 70 }]);
  });
  test('a clip over a boundary becomes two cuts with nothing lost', () => {
    expect(splitAcrossParts([part(0, 0, 60), part(1, 60, 60)], 57, 63)).toEqual([
      { part: 0, from: 57, to: 60, at: 57 },
      { part: 1, from: 0, to: 3, at: 60 },
    ]);
  });
  test('stops at the end of the recording, and copes with an unknown length', () => {
    expect(splitAcrossParts([part(0, 0, 60)], 58, 65)).toEqual([{ part: 0, from: 58, to: 60, at: 58 }]);
    expect(splitAcrossParts([part(0, 0)], 58, 65)).toEqual([{ part: 0, from: 58, to: 65, at: 58 }]);
  });
  test('time nobody filmed is left out', () => {
    expect(splitAcrossParts([part(0, 0, 20), part(1, 60, 60)], 18, 62)).toEqual([
      { part: 0, from: 18, to: 20, at: 18 },
      { part: 1, from: 0, to: 2, at: 60 },
    ]);
  });
});

describe('focusPath', () => {
  const ball = (x: (t: number) => number, from = 0, to = 10): [number, number, number][] => Array.from({ length: (to - from) * 30 }, (_, i) => [from + i / 30, x(from + i / 30), 0.5]);

  test('stays in the middle when the ball was not tracked', () => {
    expect(focusPath([], 0, 5)).toEqual([{ t: 0, x: 0.5 }]);
  });
  test('ends up where the ball is', () => {
    const path = focusPath(ball(() => 0.8), 0, 8);
    expect(focusAt(path, 7)).toBeCloseTo(0.8, 1);
  });
  test('never whips across: the pan has a speed limit', () => {
    const path = focusPath(ball((t) => (t % 1 < 0.5 ? 0.1 : 0.9)), 0, 10);
    path.slice(1).forEach((k, i) => expect(Math.abs(k.x - path[i].x) / (k.t - path[i].t)).toBeLessThanOrEqual(0.3 + 1e-9));
  });
  test('one bad detection does not move the frame', () => {
    const track = ball(() => 0.5);
    track[60] = [2, 0.99, 0.1];
    focusPath(track, 0, 5).forEach((k) => expect(k.x).toBeCloseTo(0.5, 2));
  });
});

describe('placeFrame', () => {
  const wide = { width: 1280, height: 720 };
  const tall = { width: 1080, height: 1920 };
  test('fit shows the whole picture, centred', () => {
    expect(placeFrame('fit', wide, tall, 0.5)).toEqual({ x: 0, y: 656.25, width: 1080, height: 607.5 });
  });
  test('fill covers the frame and follows the focus', () => {
    const r = placeFrame('fill', wide, tall, 0.5);
    expect(r.height).toBe(1920);
    expect(r.x).toBeCloseTo((1080 - r.width) / 2);
  });
  test('fill never shows an empty edge, however far out the focus is', () => {
    expect(placeFrame('fill', wide, tall, 0).x).toBeCloseTo(0);
    const right = placeFrame('fill', wide, tall, 1);
    expect(right.x + right.width).toBeCloseTo(1080);
  });
});

describe('exportPlan', () => {
  const aces = (n: number) => Array.from({ length: n }, (_, i) => point(`p${i}`, 2 + i * 10, { outcome: 'ace' }));

  test('a vertical clip is 9:16 and at most a minute', () => {
    const plan = exportPlan(match(aces(11)), { preset: 'vertical', frame: 'fit' });
    expect([plan.width, plan.height]).toEqual([1080, 1920]);
    expect(plan.duration).toBeLessThanOrEqual(PRESETS.vertical.maxSec);
    expect(plan.cuts.length).toBeGreaterThan(5);
  });
  test('YouTube is 16:9 and takes every highlight', () => {
    const plan = exportPlan(match(aces(11)), { preset: 'youtube', frame: 'fit' });
    expect([plan.width, plan.height]).toEqual([1920, 1080]);
    expect(plan.cuts.reduce((s, c) => s + c.to - c.from, 0)).toBeCloseTo(11 * 7.5);
  });
  test('each cut says who, the score and why; captions can be off', () => {
    const [cut] = exportPlan(match(aces(1)), { preset: 'vertical', frame: 'fit' }).cuts;
    expect(cut.caption).toEqual({ title: 'Ace', detail: 'Kim v Alex · 0-0' });
    expect(exportPlan(match(aces(1)), { preset: 'vertical', frame: 'fit', captions: false }).cuts[0].caption).toBeUndefined();
  });
  test('one chosen point can be exported even if it is not a highlight', () => {
    const plan = exportPlan(match([point('a', 2), point('b', 20)]), { preset: 'vertical', frame: 'fit', pointIndex: 1 });
    expect(plan.cuts).toMatchObject([{ part: 0, from: 19, to: 26.5, caption: { title: 'Kim wins the point' } }]);
  });
  test('highlights that overlap are not shown twice', () => {
    const plan = exportPlan(match([point('a', 2, { outcome: 'ace' }), point('b', 8, { outcome: 'ace' })]), { preset: 'youtube', frame: 'fit' });
    expect(plan.duration).toBeCloseTo(13.5); // 1 s to 14.5 s, once
  });
  test('following the ball needs a wide source squeezed into a tall frame', () => {
    const vision = { ball: Array.from({ length: 300 }, (_, i): [number, number, number] => [i / 30, 0.8, 0.5]) };
    const [cut] = exportPlan(match(aces(1)), { preset: 'vertical', frame: 'fill', vision }).cuts;
    expect(cut.focus.length).toBeGreaterThan(1);
    expect(cut.focus[0].t).toBe(0);
  });
  test('nothing to show gives an empty plan', () => {
    expect(exportPlan(match([]), { preset: 'vertical', frame: 'fit' })).toMatchObject({ cuts: [], duration: 0 });
  });
});

describe('coachParts', () => {
  test('keeps play, drops the waiting between points, and stays on the match clock', () => {
    const parts = coachParts(match([point('a', 10), point('b', 18), point('c', 90)], [part(0, 0, 200)]));
    expect(parts.map((p) => [p.index, p.offset, p.duration])).toEqual([
      [0, 9, 15.5],
      [1, 89, 7.5],
    ]);
    expect(parts[0].plan.cuts).toMatchObject([{ part: 0, from: 9, to: 24.5 }]);
  });
  test('long stretches are split so every file stays small', () => {
    const parts = coachParts(match([{ ...point('a', 0), endT: 300 }], [part(0, 0, 400)]));
    expect(parts.length).toBeGreaterThan(1);
    parts.forEach((p) => expect(p.duration).toBeLessThanOrEqual(120));
    expect(parts[1].offset).toBeCloseTo(parts[0].offset + parts[0].duration);
  });
  test('without timed points the whole recording goes', () => {
    const parts = coachParts(match([{ id: 'x', winner: 'me' }], [part(0, 0, 200)]));
    expect(parts.reduce((s, p) => s + p.duration, 0)).toBe(200);
  });
});
