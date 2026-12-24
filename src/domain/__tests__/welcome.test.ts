import { CLEAR_HEIGHT, courtPaths, farCourtShare, framing, MAX_HEIGHT, MIN_HEIGHT, project, rubberBand, VIEW } from '../courtView';
import { matchPoint, needsWelcome, PRACTICE_FIRST_SERVER, PRACTICE_FORMAT } from '../onboarding';
import { currentServer, gameDisplay, replay } from '../scoring';
import { Point } from '../types';

const score = (extra: ('me' | 'opp')[] = []) => {
  const points: Point[] = [...matchPoint(), ...extra.map((winner, i) => ({ id: `x${i}`, winner }))];
  return replay(PRACTICE_FORMAT, PRACTICE_FIRST_SERVER, points).state;
};

describe('who sees the welcome', () => {
  const fresh = { settings: { onboarded: false }, matches: {}, sessions: {} };
  test('a new player does', () => expect(needsWelcome(fresh)).toBe(true));
  test('not twice', () => expect(needsWelcome({ ...fresh, settings: { onboarded: true } })).toBe(false));
  test('not someone who already has matches or practice from an older version', () => {
    expect(needsWelcome({ ...fresh, matches: { a: {} } })).toBe(false);
    expect(needsWelcome({ ...fresh, sessions: { a: {} } })).toBe(false);
  });
});

describe('the practice point', () => {
  test('is 5–4, 40–30, on your own serve', () => {
    const s = score();
    expect(s.sets[0]).toMatchObject({ me: 5, opp: 4 });
    expect(gameDisplay(s, PRACTICE_FORMAT)).toMatchObject({ me: '40', opp: '30' });
    expect(currentServer(s)).toBe('me');
    expect(s.winner).toBeFalsy();
  });
  test('winning it wins the match', () => expect(score(['me']).winner).toBe('me'));
  test('losing it is deuce, and two more still win it', () => {
    expect(score(['opp']).winner).toBeFalsy();
    expect(score(['opp', 'me', 'me']).winner).toBe('me');
  });
});

describe('the view from behind the baseline', () => {
  const heights = Array.from({ length: 30 }, (_, i) => MIN_HEIGHT + ((MAX_HEIGHT - MIN_HEIGHT) * i) / 29);

  test('the near baseline fits the frame, corner to corner, at every height', () => {
    heights.forEach((h) => {
      const left = project(-5.485, 0, 0, h);
      expect(left.x).toBeGreaterThan(0);
      expect(left.y).toBeCloseTo(VIEW.height * 0.86, 1);
    });
  });
  test('the higher the phone, the more of the frame the far court fills', () => {
    const shares = heights.map(farCourtShare);
    shares.slice(1).forEach((s, i) => expect(s).toBeGreaterThan(shares[i]));
  });
  test('framing goes from low to better to good, once each', () => {
    const seen = heights.map(framing).filter((f, i, all) => f !== all[i - 1]);
    expect(seen).toEqual(['low', 'better', 'good']);
  });
  test('good means the far baseline really shows above the net', () => {
    const gap = (h: number) => project(0, 0.914, 23.77 / 2, h).y - project(0, 0, 23.77, h).y;
    expect(gap(CLEAR_HEIGHT)).toBeCloseTo(0, 5);
    expect(gap(CLEAR_HEIGHT + 0.1)).toBeGreaterThan(0);
    expect(gap(CLEAR_HEIGHT - 0.1)).toBeLessThan(0);
  });
  test('paths are valid at every height', () => {
    heights.forEach((h) => expect(Object.values(courtPaths(h)).join(' ')).not.toMatch(/NaN|Infinity/));
  });
  test('dragging past the ends resists, without jumping', () => {
    expect(rubberBand(1.5)).toBe(1.5);
    expect(rubberBand(MAX_HEIGHT + 1)).toBeLessThan(MAX_HEIGHT + 0.4);
    expect(rubberBand(MAX_HEIGHT + 0.001)).toBeCloseTo(MAX_HEIGHT, 2);
    expect(rubberBand(MIN_HEIGHT - 5)).toBeGreaterThan(0);
  });
});
