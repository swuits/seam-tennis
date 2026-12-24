import { careerClutch, clutchFrom, computeClutch, describeClutch } from '@/domain/clutch';
import { DEFAULT_FORMAT, Point, Side } from '@/domain/types';

const pts = (seq: string): Point[] => [...seq].map((c, i) => ({ id: `p${i}`, winner: (c === 'm' ? 'me' : 'opp') as Side }));
const base = { format: DEFAULT_FORMAT, firstServer: 'me' as Side };

test('deuce points and bounce-back', () => {
  // 40–40 after 6 points, then I win two from deuce: deuce point (won), then advantage point.
  const c = computeClutch({ ...base, points: pts('mmmooomm') });
  expect(c.deucePoints).toEqual({ made: 1, total: 1 });
  expect(c.allPoints).toEqual({ made: 5, total: 8 });
  // Points after a lost point: index 4 (lost after lost), 5 (lost), 6 (won) => 1 of 3.
  expect(c.bounceBack).toEqual({ made: 1, total: 3 });
});

test('set and match points, tiebreak points, clutch index', () => {
  const hold = (s: 'm' | 'o') => s.repeat(4);
  // 6–6, tiebreak 7–0 to me (set 1), then 6–0 set 2 -> match points converted.
  let seq = '';
  for (let i = 0; i < 6; i++) seq += hold('m') + hold('o');
  seq += 'mmmmmmm';
  for (let i = 0; i < 6; i++) seq += hold('m');
  const c = computeClutch({ ...base, points: pts(seq) });
  expect(c.tiebreakPoints).toEqual({ made: 7, total: 7 });
  expect(c.setPointsConverted.made).toBeGreaterThanOrEqual(1);
  expect(c.matchPointsConverted).toEqual({ made: 1, total: 1 });
  expect(c.setPointsSaved.total).toBe(0);
  expect(c.clutchIndex).not.toBeNull();
  expect((c.clutchIndex as number) > 0).toBe(true);
  expect(computeClutch({ ...base, points: pts('mm') }).clutchIndex).toBeNull();
});

test('descriptions', () => {
  expect(describeClutch(null, 'tooFew')).toMatch(/few more/);
  expect(describeClutch(19, 'rises')).toMatch(/raise/);
  expect(describeClutch(-19, 'fades')).toMatch(/slip/);
  expect(describeClutch(0, 'steady')).toMatch(/Steady/);
  expect(describeClutch(-9, 'unclear')).toMatch(/^Worse than usual/);
});

test('many matches together can show what one cannot', () => {
  const split = (pressure: number) => ({ serve: { pressure: { made: pressure, total: 20 }, other: { made: 60, total: 100 } }, receive: { pressure: { made: 0, total: 0 }, other: { made: 0, total: 0 } } });
  const one = { ...computeClutch({ ...base, points: [] }), split: split(15), pressurePoints: { made: 15, total: 20 } };
  expect(clutchFrom(one.split).verdict).toBe('unclear');
  expect(careerClutch(Array(6).fill(one))).toEqual({ pressurePoints: { made: 90, total: 120 }, clutchIndex: 15, verdict: 'rises' });
  expect(clutchFrom(split(2)).verdict).toBe('fades');
});
