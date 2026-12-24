import { analyseGame, analyseOne } from '@/features/analytics/useMatchAnalysis';
import { DEFAULT_FORMAT, Match, Point } from '../types';

jest.mock('@/store/useAppStore', () => ({ useAppStore: jest.fn() }));

const GOALS = { weeklyMatches: 1, weeklyMinutes: 60, firstServePct: 0.6 };
const points = (n: number, patch: Partial<Point> = {}): Point[] => Array.from({ length: n }, (_, i) => ({ id: `${i}`, winner: i % 3 ? 'me' : 'opp', serve: i % 2 ? 'first' : 'double', ...patch }));
const match = (patch: Partial<Match>): Match => ({
  id: 'm', kind: 'singles', myName: 'Sam', opponentName: 'Alex', format: DEFAULT_FORMAT, firstServer: 'me', points: points(40),
  status: 'finished', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', video: [], comments: [], ...patch,
});

test('only finished, long enough, checked singles matches count', () => {
  const all = [
    match({}),
    match({ status: 'live' }),
    match({ kind: 'doubles' }),
    match({ points: points(10) }),
    match({ points: points(40, { auto: { method: 'noBounce', confidence: 0.2 } }) }),
  ];
  expect(analyseGame(all, {}, GOALS).used).toBe(1);
});

test('no matches: no evidence, no advice', () => {
  expect(analyseGame([], {}, GOALS)).toMatchObject({ used: 0, career: null, insights: [] });
});

test('one match without video still has evidence', () => {
  const a = analyseOne(match({}), undefined, GOALS);
  expect(a.video).toBeNull();
  expect(a.evidence.points).toBeGreaterThan(0);
});

test('doubles: numbers, but no advice to one player', () => {
  const singles = analyseOne(match({}), undefined, GOALS);
  expect(singles.insights.length).toBeGreaterThan(0);
  expect(analyseOne(match({ kind: 'doubles' }), undefined, GOALS).insights).toEqual([]);
});

test('imported matches count for takeaways but not for trends', () => {
  const g = analyseGame([match({}), match({ source: 'imported' })], {}, GOALS);
  expect(g.used).toBe(2);
  expect(Math.max(...g.trends.map((t) => t.values.length))).toBe(1);
});

test('a match is counted once until it or its video changes', () => {
  const m = match({});
  const first = analyseOne(m, undefined, GOALS).evidence;
  expect(analyseOne(m, undefined, GOALS).evidence).toBe(first);
  expect(analyseOne({ ...m }, undefined, GOALS).evidence).not.toBe(first);
  const entry = { status: 'done', result: { bounces: [], shots: [] } } as unknown as Parameters<typeof analyseOne>[1];
  expect(analyseOne(m, entry, GOALS).video).not.toBeNull();
});
