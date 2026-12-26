import { bounceMarks, isCourtView, trailLines } from '../overlay';
import { DEFAULT_FORMAT, Match } from '../types';
import { VisionBounce } from '../vision';

const bounce = (t: number, x: number, y: number, kmh?: number): VisionBounce => ({
  t, img: [0.5, 0.5], court: [x, y], rallyCall: 'in', marginM: 1, speed: kmh ? { kmh, hitT: t - 0.5, distanceM: 18 } : null,
});
const match = (points: Match['points']): Pick<Match, 'format' | 'firstServer' | 'points'> => ({ format: DEFAULT_FORMAT, firstServer: 'me', points });

describe('bounceMarks', () => {
  test('judges a serve against the service box, not the whole court', () => {
    // 9 m past the net: inside the court, but well long for a serve.
    const marks = bounceMarks(match([{ id: 'a', winner: 'me', startT: 10, endT: 14 }]), { bounces: [bounce(11, -2, -9, 180)], shots: [] });
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ t: 11, call: 'out', kmh: 180 });
  });

  test('bounces outside every scored point are judged as rally balls', () => {
    expect(bounceMarks(match([]), { bounces: [bounce(11, 0, -9)] })[0]).toMatchObject({ call: 'in', kmh: null });
  });
});

describe('isCourtView', () => {
  test('hides court lines while the broadcast shows another camera', () => {
    expect(isCourtView([[0, 10], [20, 30]], 5)).toBe(true);
    expect(isCourtView([[0, 10], [20, 30]], 15)).toBe(false);
  });
  test('older results without camera data always show them', () => {
    expect(isCourtView(undefined, 15)).toBe(true);
  });
});

describe('trailLines', () => {
  const ball: [number, number, number][] = [[1, 0.1, 0.1], [1.03, 0.2, 0.2], [1.3, 0.8, 0.8], [1.33, 0.9, 0.9]];

  test('joins neighbouring samples but never draws across a gap in tracking', () => {
    const lines = trailLines(ball, 1.34, 0.5);
    expect(lines.map((l) => [l.from, l.to])).toEqual([[[0.1, 0.1], [0.2, 0.2]], [[0.8, 0.8], [0.9, 0.9]]]);
  });
  test('fades with age', () => {
    const [old, fresh] = trailLines(ball, 1.34, 0.5);
    expect(fresh.strength).toBeGreaterThan(old.strength);
    expect(old.strength).toBeGreaterThan(0);
  });
});
