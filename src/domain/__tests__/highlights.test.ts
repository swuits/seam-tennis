import { findHighlights, pickHighlights } from '../highlights';
import { DEFAULT_FORMAT, Match, Point, Side } from '../types';

let n = 0;
const at = (winner: Side, extra: Partial<Point> = {}): Point => {
  const startT = n++ * 30;
  return { id: `p${n}`, winner, startT, endT: startT + 6, ...extra };
};
const match = (points: Point[]): Pick<Match, 'format' | 'firstServer' | 'points'> => ({ format: DEFAULT_FORMAT, firstServer: 'me', points });
const game = (winner: Side): Point[] => [at(winner), at(winner), at(winner), at(winner)];
beforeEach(() => {
  n = 0;
});

describe('findHighlights', () => {
  test('an ordinary point is not a highlight', () => {
    expect(findHighlights(match([at('me'), at('opp', { outcome: 'unforcedError' })]))).toEqual([]);
  });

  test('says why each one was chosen', () => {
    const h = findHighlights(match([at('me', { outcome: 'ace' }), at('opp', { outcome: 'winner' }), at('me', { rallyLength: 14 })]));
    expect(h.map((x) => [x.pointIndex, x.winner, x.reasons])).toEqual([
      [0, 'me', ['ace']],
      [1, 'opp', ['winner']],
      [2, 'me', ['longRally']],
    ]);
  });

  test('the point that wins the match outranks a plain winner', () => {
    const points = [...Array.from({ length: 12 }, () => game('me')).flat()];
    const h = findHighlights(match([{ ...points[0], outcome: 'winner' }, ...points.slice(1)]));
    const best = [...h].sort((a, b) => b.score - a.score)[0];
    expect(best).toMatchObject({ pointIndex: 47, reasons: ['matchPoint'] });
  });

  test('a break point counts whoever wins it', () => {
    const h = findHighlights(match([at('opp'), at('opp'), at('opp'), at('me')]));
    expect(h).toMatchObject([{ pointIndex: 3, reasons: ['breakPoint'] }]);
  });

  test('a guess Seam is unsure of is not celebrated as a winner', () => {
    const unsure = { outcome: 'winner' as const, auto: { method: 'x', confidence: 0.4 } };
    expect(findHighlights(match([at('me', unsure)]))).toEqual([]);
    expect(findHighlights(match([at('me', { ...unsure, auto: { method: 'x', confidence: 0.9 } })]))).toHaveLength(1);
  });

  test('points without video times are left out', () => {
    expect(findHighlights(match([{ id: 'x', winner: 'me', outcome: 'ace' }]))).toEqual([]);
  });

  test('a very long rally is cut to how it ended', () => {
    const [h] = findHighlights(match([{ id: 'x', winner: 'me', outcome: 'winner', startT: 100, endT: 160 }]));
    expect(h.end).toBe(161.5);
    expect(h.end - h.start).toBe(25);
  });
});

describe('pickHighlights', () => {
  const all = () =>
    findHighlights(match([at('me', { outcome: 'winner' }), at('opp', { outcome: 'ace' }), at('me', { outcome: 'ace', rallyLength: 14 }), at('me', { outcome: 'winner' })]));

  test('keeps the best that fit the time, in the order they were played', () => {
    // Each clip is 8.5 s, so 20 s holds two: the ace with a long rally first, then an ace.
    expect(pickHighlights(all(), { maxSec: 20 }).map((h) => h.pointIndex)).toEqual([1, 2]);
  });

  test("can keep to one player's points", () => {
    expect(pickHighlights(all(), { side: 'me' }).map((h) => h.pointIndex)).toEqual([0, 2, 3]);
  });

  test('never returns more time than asked for, even if the best clip is too long', () => {
    expect(pickHighlights(all(), { maxSec: 5 })).toEqual([]);
  });
});
