import { computeRating, expectedShare, gameShare, matchupNote, START_RATING } from '@/domain/rating';
import { DEFAULT_FORMAT, Match, Point, Side } from '@/domain/types';

const games = (...s: ('m' | 'o')[]) => s.map((x) => x.repeat(4)).join('');
const pts = (seq: string): Point[] => [...seq].map((c, i) => ({ id: `p${i}`, winner: (c === 'm' ? 'me' : 'opp') as Side }));
const m = (id: string, seq: string, date: string, opp = 'Carlos'): Match => ({
  id, kind: 'singles', myName: 'Me', opponentName: opp, format: DEFAULT_FORMAT, firstServer: 'me', points: pts(seq),
  status: 'finished', createdAt: date, updatedAt: '', video: [], comments: [],
});
const sixLove = games(...(Array(6).fill('m') as 'm'[]));
const loveSix = games(...(Array(6).fill('o') as 'o'[]));
// 6–4 6–4: alternate holds then a break at the end of each set.
const sixFour = games('m', 'o', 'm', 'o', 'm', 'o', 'm', 'o', 'm', 'm');

test('expected share is symmetric and 0.5 when equal', () => {
  expect(expectedShare(1500, 1500)).toBe(0.5);
  expect(expectedShare(1700, 1500) + expectedShare(1500, 1700)).toBeCloseTo(1);
});

test('game share counts games, not sets', () => {
  expect(gameShare(m('a', sixLove + sixLove, '1'))).toBe(1);
  expect(gameShare(m('a', sixFour + sixFour, '1'))).toBeCloseTo(12 / 20);
  expect(gameShare(m('a', 'mmm', '1'))).toBeNull();
});

test('a dominant win moves the rating more than a close one', () => {
  const big = computeRating([m('a', sixLove + sixLove, '2026-01-01')]);
  const close = computeRating([m('a', sixFour + sixFour, '2026-01-01')]);
  expect(big.rating).toBeGreaterThan(close.rating);
  expect(close.rating).toBeGreaterThan(START_RATING);
  expect(big.opponents.carlos).toBeLessThan(START_RATING);
  expect(big.history[0]).toMatchObject({ matchId: 'a', opponentName: 'Carlos' });
});

test('losses lower it, unfinished/live matches are ignored, peak is tracked', () => {
  const r = computeRating([
    m('a', sixLove + sixLove, '2026-01-01'),
    m('b', loveSix + loveSix, '2026-01-02', 'Jannik'),
    { ...m('c', sixLove + sixLove, '2026-01-03'), status: 'live' },
    m('d', 'mmmm', '2026-01-04'),
  ]);
  expect(r.history).toHaveLength(2);
  expect(r.rating).toBeLessThan(r.peak);
});

test('matchup notes', () => {
  expect(matchupNote(1500, 1510)).toMatch(/Dead even/);
  expect(matchupNote(1700, 1500)).toMatch(/favoured/);
  expect(matchupNote(1400, 1600)).toMatch(/Underdog/);
});
