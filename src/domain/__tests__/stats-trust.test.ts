/** Numbers a player would be misled by: these used to be wrong. */
import { computeClutch, describeClutch } from '../clutch';
import { median, rateDifferenceZ, sumRatios, wilson } from '../analytics/confidence';
import { weeklyProgress } from '../practice';
import { computeStats, serveTagging } from '../stats';
import { DEFAULT_FORMAT, DEFAULT_GOALS, Match, Point, Side } from '../types';

const p = (winner: Side, extra: Partial<Point> = {}, i = Math.random()): Point => ({ id: String(i), winner, ...extra });
const m = (points: Point[], firstServer: Side = 'me') => ({ format: DEFAULT_FORMAT, firstServer, points });
const lcg = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('serve percentages need the whole picture', () => {
  test('quick scoring with a few voice "fault"s does not become 0% first serves', () => {
    const points = Array.from({ length: 24 }, (_, i) => p(i % 3 ? 'me' : 'opp', i % 8 === 0 ? { serve: 'second' } : {}));
    const s = computeStats(m(points));
    expect(serveTagging(m(points)).complete).toEqual({ me: false, opp: false });
    expect(s.me.firstServeIn.total).toBe(0);
    expect(s.me.secondServePointsWon.total).toBe(0);
    // Points won on serve never needed the tag.
    expect(s.me.servicePointsWon.total + s.opp.servicePointsWon.total).toBe(24);
  });

  test('a couple of untagged points do not throw the rest away', () => {
    const points = Array.from({ length: 20 }, (_, i) => p('me', i === 3 ? {} : { serve: i % 4 === 0 ? 'second' : 'first' }));
    const s = computeStats(m(points));
    expect(s.me.firstServeIn.total + s.opp.firstServeIn.total).toBe(19);
  });

  test('a match partly tagged all-second for one player only hides that player', () => {
    // I tag my own serves carefully; the opponent's only when I say "fault".
    const points = Array.from({ length: 40 }, (_, i) => {
      const mine = Math.floor(i / 4) % 2 === 0;
      return p('me', mine ? { serve: i % 4 === 0 ? 'second' : 'first' } : i % 4 === 0 ? { serve: 'second' } : {});
    });
    const s = computeStats(m(points));
    expect(s.me.firstServeIn).toEqual({ made: 15, total: 20 });
    expect(s.opp.firstServeIn.total).toBe(0);
  });

  test('the weekly first-serve goal ignores matches without full serve tags', () => {
    const match = { ...m(Array.from({ length: 24 }, (_, i) => p('me', i % 8 === 0 ? { serve: 'second' as const } : {}))), createdAt: '2026-12-23T10:00:00Z' } as Match;
    expect(weeklyProgress(DEFAULT_GOALS, [match], [], new Date('2026-12-24T10:00:00Z')).firstServePct).toBeNull();
  });
});

describe('outcomes that cannot have happened', () => {
  test('an ace or service winner only counts for the server', () => {
    const s = computeStats(m([p('me', { outcome: 'ace' }), p('me', { outcome: 'serviceWinner' })], 'opp'));
    expect(s.me.aces).toBe(0);
    expect(s.me.winners).toBe(0);
    expect(s.me.pointsWon).toBe(2);
  });

  test('a double fault only counts against the server', () => {
    const s = computeStats(m([p('me', { outcome: 'doubleFault' })], 'me'));
    expect(s.me.doubleFaults + s.opp.doubleFaults).toBe(0);
  });

  test('a double fault known only from the serve tag still counts', () => {
    expect(computeStats(m([p('opp', { serve: 'double' })])).me.doubleFaults).toBe(1);
  });

  test('points recorded after the match was won are ignored everywhere', () => {
    const points = [...Array.from({ length: 48 }, () => p('me', { rallyLength: 2 })), p('opp', { rallyLength: 99 })];
    expect(computeStats(m(points)).longestRally).toBe(2);
  });
});

describe('clutch', () => {
  test('players with no clutch effect are rarely told they have one', () => {
    const rnd = lcg(11);
    let told = 0;
    let n = 0;
    for (let k = 0; k < 600; k++) {
      // Server wins 62% of points, on every point alike.
      const played: Point[] = [];
      let server: Side = 'me';
      let game = { me: 0, opp: 0 };
      for (let i = 0; i < 160; i++) {
        const holds = rnd() < 0.62;
        const winner: Side = holds ? server : server === 'me' ? 'opp' : 'me';
        played.push(p(winner, {}, i));
        game = { ...game, [winner]: game[winner] + 1 };
        if (Math.max(game.me, game.opp) >= 4 && Math.abs(game.me - game.opp) >= 2) {
          server = server === 'me' ? 'opp' : 'me';
          game = { me: 0, opp: 0 };
        }
      }
      const c = computeClutch(m(played));
      if (c.clutchIndex === null) continue;
      n += 1;
      if (c.verdict === 'rises' || c.verdict === 'fades') told += 1;
    }
    expect(n).toBeGreaterThan(400);
    expect(told / n).toBeLessThan(0.12);
  });

  test('the index allows for who was serving', () => {
    // I win every service point and lose every return point; break points against my return game
    // are all return points. Losing them is exactly what my return record predicts.
    const game = (w: Side) => Array.from({ length: 4 }, () => p(w));
    const points = Array.from({ length: 10 }, (_, g) => game(g % 2 === 0 ? 'me' : 'opp')).flat();
    const c = computeClutch(m(points));
    expect(c.clutchIndex === null || Math.abs(c.clutchIndex) <= 5).toBe(true);
  });

  test('a real, large effect is reported', () => {
    expect(describeClutch(20, 'rises')).toMatch(/raise/);
    expect(describeClutch(-20, 'fades')).toMatch(/slip/);
    expect(describeClutch(9, 'unclear')).toMatch(/luck/);
  });
});

describe('confidence helpers', () => {
  test('wilson interval', () => {
    const w = wilson({ made: 5, total: 10 });
    expect(w?.low).toBeCloseTo(0.2366, 3);
    expect(w?.high).toBeCloseTo(0.7634, 3);
    expect(wilson({ made: 0, total: 5 })?.low).toBe(0);
    expect(wilson({ made: 5, total: 5 })?.high).toBe(1);
    expect(wilson({ made: 0, total: 0 })).toBeNull();
  });
  test('difference between two rates', () => {
    expect(rateDifferenceZ({ made: 60, total: 100 }, { made: 40, total: 100 })).toBeCloseTo(2.828, 2);
    expect(rateDifferenceZ({ made: 0, total: 0 }, { made: 4, total: 10 })).toBeNull();
    expect(rateDifferenceZ({ made: 3, total: 3 }, { made: 4, total: 4 })).toBeNull();
  });
  test('sums and medians', () => {
    expect(sumRatios([{ made: 1, total: 2 }, { made: 3, total: 4 }])).toEqual({ made: 4, total: 6 });
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
