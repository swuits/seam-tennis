import { ballChangePoints, careerStamps, isBallChangeGame, matchStamps, greeting, resultCall } from '@/domain/lore';
import { DEFAULT_FORMAT, Match, Point, Side } from '@/domain/types';

const pts = (seq: string): Point[] => [...seq].map((c, i) => ({ id: `p${i}`, winner: (c === 'm' ? 'me' : 'opp') as Side }));
/** n games, each won 4–0 by the given side. */
const games = (...sides: ('m' | 'o')[]) => sides.map((s) => s.repeat(4)).join('');

const match = (seq: string, extra: Partial<Match> = {}): Match => ({
  id: 'x', kind: 'singles', myName: 'Me', opponentName: 'Op', format: DEFAULT_FORMAT, firstServer: 'me',
  points: pts(seq), status: 'finished', createdAt: '2026-01-01', updatedAt: '', video: [], comments: [], ...extra,
});

describe('new balls, please', () => {
  test('ITF 7 then 9', () => {
    expect([6, 7, 8, 15, 16, 25].map((g) => isBallChangeGame(g))).toEqual([false, true, false, false, true, true]);
  });

  test('called after the 7th and 16th games', () => {
    // 6–0 to me, then 1–0 (7 games), ... then 6-0 6-0 ends on game 12. Use a long 3rd... keep to 16 games:
    // set 1: 6-0 (6 games); set 2: alternate holds to 5-5 (10 games) = 16 games total.
    const seq = games('m', 'm', 'm', 'm', 'm', 'm') + games('m', 'o', 'm', 'o', 'm', 'o', 'm', 'o', 'm', 'o');
    const calls = ballChangePoints(DEFAULT_FORMAT, 'me', pts(seq));
    expect(calls).toEqual([7 * 4 - 1, 16 * 4 - 1]);
  });

  test('a change due before a tiebreak waits for the next game', () => {
    // Change due after game 7; we construct 6-6 in set 1 => game 12 not due (7, 16). Make first=12 instead.
    const seq = games('m', 'o', 'm', 'o', 'm', 'o', 'm', 'o', 'm', 'o', 'm', 'o') + 'mmmmmmm' + games('m');
    const calls = ballChangePoints(DEFAULT_FORMAT, 'me', pts(seq), { first: 12, every: 9 });
    // Not at 6–6 (tiebreak next), not inside the tiebreak; at the end of the tiebreak (set over, next set starts).
    expect(calls).toEqual([12 * 4 + 7 - 1]);
  });
});

describe('stamps', () => {
  test('bagel, double bagel, love holds and golden set', () => {
    const seq = games('m', 'm', 'm', 'm', 'm', 'm', 'm', 'm', 'm', 'm', 'm', 'm');
    const s = matchStamps(match(seq, { surface: 'clay' }));
    expect(s).toEqual(expect.arrayContaining(['bagel', 'doubleBagel', 'goldenSet', 'loveHold', 'clay']));
    expect(s).not.toContain('breadstick');
  });

  test('breadstick and comeback, saved match point', () => {
    // Lose set 1 0-6, win set 2 6-1, set 3: opp gets to 5-0 40-0 (match points), then I win.
    const set1 = games('o', 'o', 'o', 'o', 'o', 'o');
    const set2 = games('m', 'o', 'm', 'm', 'm', 'm', 'm');
    const set3 = games('o', 'o', 'o', 'o', 'o') + 'ooo' + 'mmmmm' + games('m', 'm', 'm', 'm', 'm', 'm', 'm');
    const s = matchStamps(match(set1 + set2 + set3, { surface: 'grass' }));
    expect(s).toEqual(expect.arrayContaining(['breadstick', 'comeback', 'savedMatchPoint', 'grass']));
  });

  test('losses earn no surface stamp; career slam needs all three', () => {
    const lose = games('o', 'o', 'o', 'o', 'o', 'o', 'o', 'o', 'o', 'o', 'o', 'o');
    expect(matchStamps(match(lose, { surface: 'hard' }))).not.toContain('hard');
    const win = games('m', 'm', 'm', 'm', 'm', 'm', 'm', 'm', 'm', 'm', 'm', 'm');
    const career = careerStamps([
      match(win, { id: 'a', surface: 'clay', createdAt: '2026-01-01' }),
      match(win, { id: 'b', surface: 'grass', createdAt: '2026-02-01' }),
      match(win, { id: 'c', surface: 'hard', createdAt: '2026-03-01' }),
    ]);
    expect(career.find((c) => c.id === 'careerSlam')).toEqual({ id: 'careerSlam', count: 1, first: '2026-03-01' });
    expect(career.find((c) => c.id === 'bagel')?.count).toBe(3);
  });

  test('aces', () => {
    const seq = games('m', 'm', 'm', 'm', 'm', 'm', 'm', 'm', 'm', 'm', 'm', 'm');
    const m = match(seq);
    const withAces = { ...m, points: m.points.map((p, i) => (i < 8 && i % 2 === 0 ? { ...p, outcome: 'ace' as const } : p)) };
    // Points 0,2 in game 1 (my serve), 4,6 in game 2 (their serve), so only my-serve aces count.
    expect(matchStamps(withAces)).not.toContain('acesFive');
    const many = { ...m, points: m.points.map((p, i) => (i < 4 || (i >= 8 && i < 12) ? { ...p, outcome: 'ace' as const } : p)) };
    expect(matchStamps(many)).toContain('acesFive');
  });
});

test('umpire voice', () => {
  expect(greeting(new Date(2026, 0, 1, 9))).toBe('Good morning');
  expect(greeting(new Date(2026, 0, 1, 20))).toBe('Good evening');
  expect(resultCall('match')).toBe('Game, set and match.');
  expect(resultCall('set')).toBe('Game and set.');
  expect(resultCall('game')).toBe('Game.');
});

test('a different chair note each day, cycling', () => {
  const { chairNote, CHAIR_NOTES } = jest.requireActual('@/domain/lore');
  const d0 = new Date(Date.UTC(2026, 0, 1, 12));
  const seen = new Set(Array.from({ length: CHAIR_NOTES.length }, (_, i) => chairNote(new Date(d0.getTime() + i * 86_400_000))));
  expect(seen.size).toBe(CHAIR_NOTES.length);
});
