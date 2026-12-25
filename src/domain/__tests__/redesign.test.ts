import { courtPlan, landingSpot, scatter, serveSpot } from '@/domain/courtPlan';
import { fitSize, textWidth } from '@/domain/letters';
import { posterSpec, resultOf, setLine } from '@/domain/posterArt';
import { initialState, replay } from '@/domain/scoring';
import { pointStatus, scoreSummary } from '@/domain/scoreText';
import { DEFAULT_FORMAT, Match, MatchFormat, Point, Side } from '@/domain/types';
import { dayName } from '@/domain/when';
import { gameChance, tiebreakChance, turningPoint, winChance } from '@/domain/winChance';

const format: MatchFormat = { ...DEFAULT_FORMAT, bestOf: 3, noAd: false, finalSet: 'tiebreak' };
const names = { me: 'Me', opp: 'Alex' };
/** "mmoo" → points; `game(x)` is a love game. */
const pts = (s: string): Point[] => [...s].map((c, i) => ({ id: `p${i}`, winner: c === 'm' ? 'me' : 'opp' }));
const games = (s: string): string => [...s].map((c) => c.repeat(4)).join('');
const at = (s: string, first: Side = 'me') => replay(format, first, pts(s)).state;
const match = (over: Partial<Match> = {}): Match => ({
  id: 'abc',
  kind: 'singles',
  myName: 'Me',
  opponentName: 'Alex',
  format,
  firstServer: 'me',
  points: pts(games('m'.repeat(12))),
  status: 'finished',
  createdAt: '2026-12-20T10:00:00',
  updatedAt: '2026-12-20T10:00:00',
  video: [],
  comments: [],
  ...over,
});

describe('win chance', () => {
  test('a game: 50/50 points are even, deuce equals 30-30, a server is the favourite', () => {
    expect(gameChance(0, 0, 0.5, false)).toBeCloseTo(0.5);
    expect(gameChance(3, 3, 0.62, false)).toBeCloseTo(gameChance(2, 2, 0.62, false));
    expect(gameChance(0, 0, 0.62, false)).toBeGreaterThan(0.75);
    expect(gameChance(4, 3, 0.62, false)).toBeGreaterThan(gameChance(3, 4, 0.62, false));
    expect(gameChance(3, 3, 0.62, true)).toBeCloseTo(0.62);
  });

  test('a tiebreak is symmetric, even when it runs long', () => {
    expect(tiebreakChance(0, 0, 7)).toBeCloseTo(0.5);
    expect(tiebreakChance(5, 3, 7) + tiebreakChance(3, 5, 7)).toBeCloseTo(1);
    expect(tiebreakChance(15, 14, 7)).toBeCloseTo(0.75);
    expect(tiebreakChance(16, 14, 7)).toBe(1);
  });

  test('a match: both sides of any score add up to one', () => {
    for (const s of ['', 'm', 'mmoom', games('mom'), games('mmmmmm'), games('momomomomomo') + 'mmo']) {
      const flipped = [...s].map((c) => (c === 'm' ? 'o' : 'm')).join('');
      expect(winChance(at(s), format) + winChance(at(flipped, 'opp'), format)).toBeCloseTo(1, 6);
    }
    expect(winChance(at(games('m'.repeat(12))), format)).toBe(1);
  });

  test('advantage sets and match tiebreaks stay between 0 and 1', () => {
    for (const finalSet of ['advantage', 'matchTiebreak'] as const) {
      const f: MatchFormat = { ...format, finalSet };
      const s = games('mmmmmm' + 'oooooo' + 'momomomomomomomo') + 'mm';
      const p = winChance(replay(f, 'me', pts(s)).state, f);
      expect(p).toBeGreaterThan(0);
      expect(p).toBeLessThanOrEqual(1);
    }
  });

  test('the turning point is one the winner won, and it raised their chance', () => {
    const s = games('oooomo') + 'oo' + 'mmmm' + games('o') + games('mmmmmm') + games('mmmomm') + games('m');
    const points = pts(s);
    const { winner } = replay(format, 'me', points).state;
    const turn = turningPoint(format, 'me', points);
    expect(winner).toBe('me');
    expect(turn).not.toBeNull();
    expect(points[turn!.index].winner).toBe('me');
    expect(turn!.after).toBeGreaterThan(turn!.before);
    expect(turningPoint(format, 'me', points.slice(0, 20))).toBeNull();
  });
});

describe('score in words', () => {
  test('says what the next point means', () => {
    expect(pointStatus(initialState(format, 'opp'), format, names)).toBe('Alex to serve');
    expect(pointStatus(at('ooo'), format, names)).toBe('Break point, Alex');
    expect(pointStatus(at('mmmooo'), format, names)).toBe('Deuce');
    expect(pointStatus(at(games('mmmmm') + 'mmm'), format, names)).toBe('Set point, Me');
    expect(pointStatus(at(games('m'.repeat(11)) + 'mmm'), format, names)).toBe('Match point, Me');
    expect(pointStatus(at(games('momomomomomo')), format, names)).toBe('Tiebreak');
    expect(pointStatus(at(games('m'.repeat(12))), format, names)).toBe('Me wins the match');
  });

  test('reads the whole score out', () => {
    expect(scoreSummary(at(games('m') + 'o'), format, names)).toBe('Me 1. Alex 0. Game score 0 15. Alex serving.');
    expect(scoreSummary(at(games('m'.repeat(12))), format, names)).toBe('Match over. Me wins. Sets: Me 6, 6; Alex 0, 0.');
  });
});

describe('court plan', () => {
  const plan = courtPlan(390, 844, { top: 112, bottom: 106, side: 30 });

  test('is symmetric about the net, with service lines in proportion', () => {
    expect(plan.net - plan.court.y).toBeCloseTo(plan.court.y + plan.court.height - plan.net);
    expect(plan.net - plan.farService).toBeCloseTo(plan.nearService - plan.net);
    expect((plan.nearService - plan.net) / (plan.court.height / 2)).toBeCloseTo(0.5385, 3);
    expect(plan.left - plan.court.x).toBeCloseTo(plan.court.x + plan.court.width - plan.right);
  });

  test('servers stand behind their own baseline and swap sides every point', () => {
    const [deuce, ad] = [serveSpot(plan, 'me', 0, 20), serveSpot(plan, 'me', 1, 20)];
    expect(deuce.x).toBeGreaterThan(plan.centre);
    expect(ad.x).toBeLessThan(plan.centre);
    expect(deuce.y).toBeGreaterThan(plan.court.y + plan.court.height);
    // The far player faces you, so their right is your left.
    expect(serveSpot(plan, 'opp', 0, 20).x).toBeLessThan(plan.centre);
    expect(serveSpot(plan, 'opp', 0, 20).y).toBeLessThan(plan.court.y);
  });

  test('winning shots land inside the loser’s half, always in the same place', () => {
    for (let i = 0; i < 300; i++) {
      const mine = landingSpot(plan, 'me', i);
      expect(mine.y).toBeLessThan(plan.net);
      expect(mine.y).toBeGreaterThan(plan.court.y);
      expect(landingSpot(plan, 'opp', i).y).toBeGreaterThan(plan.net);
      expect(mine.x).toBeGreaterThan(plan.left);
      expect(mine.x).toBeLessThan(plan.right);
      expect(landingSpot(plan, 'me', i)).toEqual(mine);
      expect(scatter(i)).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('posters', () => {
  test('any name fits the sheet', () => {
    for (const opponentName of ['Al', 'Christopher Featherstonehaugh', 'Zoë', '李娜', 'WWWWWWWWWWWW']) {
      const spec = posterSpec(match({ opponentName }));
      for (const line of spec.title) expect(textWidth(line.text, 'SeamPoster', -0.045) * line.size).toBeLessThanOrEqual(284.01);
    }
    expect(fitSize('', 'SeamPoster', 100, 40)).toBe(40);
  });

  test('the picture follows the surface and never changes for the same match', () => {
    expect(posterSpec(match({ surface: 'clay' })).art).toBe('clay');
    expect(posterSpec(match({ surface: 'carpet' })).art).toBe('indoor');
    expect(posterSpec(match()).art).toBe('hard');
    const now = new Date('2026-12-24T09:00:00');
    expect(posterSpec(match(), now)).toEqual(posterSpec(match(), now));
    const looks = new Set(Array.from({ length: 30 }, (_, i) => { const s = posterSpec(match({ id: `match-${i}` })); return `${s.mirrored}${s.tilt}${s.shift}`; }));
    expect(looks.size).toBeGreaterThan(20);
  });

  test('score, result and caption', () => {
    expect(setLine(match())).toBe('6–0 6–0');
    expect(resultOf(match())).toBe('won');
    expect(resultOf(match({ points: pts('mm') }))).toBe('unfinished');
    expect(resultOf(match({ points: pts('mm'), status: 'live' }))).toBe('live');
    expect(posterSpec(match({ location: 'Lincoln Park' }), new Date('2026-12-21T09:00:00')).caption).toBe('Lincoln Park, yesterday');
    expect(posterSpec(match({ points: [] })).score.text).toBe('First ball soon');
  });

  test('days are named the way people say them', () => {
    const now = new Date('2026-12-24T09:00:00');
    expect(dayName('2026-12-24T01:00:00', now)).toBe('today');
    expect(dayName('2026-12-23T23:59:00', now)).toBe('yesterday');
    expect(dayName('2026-12-20T10:00:00', now)).toBe('Sunday');
    expect(dayName('2025-12-20T10:00:00', now)).toMatch(/2025/);
  });
});
