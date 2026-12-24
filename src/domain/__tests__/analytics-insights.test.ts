import { allCourts, Evidence, emptySideEvidence, isReliable, matchEvidence, rallyBucket, sumEvidence } from '../analytics/evidence';
import { GLOSSARY } from '../analytics/glossary';
import { findInsights, Insight, suggestedDrills } from '../analytics/insights';
import { PlayerShot } from '../analytics/shots';
import { describeTrend, findTrends, overdispersion, TREND_METRICS } from '../analytics/trends';
import { clutchFrom } from '../clutch';
import { DRILL_TEMPLATES } from '../practice';
import { applyPoint, currentServer, initialState } from '../scoring';
import { computeStats, Ratio } from '../stats';
import { DEFAULT_FORMAT, Point, Side } from '../types';

const lcg = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const OPTIONS = { firstServeGoal: 0.6, opponent: 'Alex' };
const r = (made: number, total: number): Ratio => ({ made, total });
const none = () => r(0, 0);

const blank = (patch: Partial<Evidence> = {}): Evidence => ({
  matches: 1,
  points: 100,
  unsure: 0,
  rallyEstimated: 0,
  me: emptySideEvidence(),
  opp: emptySideEvidence(),
  pressure: { serve: { pressure: none(), other: none() }, receive: { pressure: none(), other: none() } },
  ...patch,
});
const me = (patch: Partial<Evidence['me']>): Evidence => blank({ me: { ...emptySideEvidence(), ...patch } });
const only = (e: Evidence): Insight => {
  const all = findInsights(e, OPTIONS);
  expect(all).toHaveLength(1);
  return all[0];
};

/** Two evenly matched, fully tagged players whose chances never change. */
function evenMatch(rnd: () => number): Point[] {
  const points: Point[] = [];
  let state = initialState(DEFAULT_FORMAT, 'me');
  while (!state.winner) {
    const server = currentServer(state);
    const first = rnd() < 0.6;
    const serverWins = rnd() < 0.6;
    const winner: Side = serverWins ? server : server === 'me' ? 'opp' : 'me';
    const x = rnd();
    points.push({ id: `${points.length}`, winner, serve: first ? 'first' : 'second', outcome: x < 0.35 ? 'winner' : x < 0.65 ? 'forcedError' : 'unforcedError', rallyLength: 1 + Math.floor(rnd() * 9) });
    state = applyPoint(state, DEFAULT_FORMAT, winner);
  }
  return points;
}

describe('evidence', () => {
  const points = evenMatch(lcg(5));
  const m = { format: DEFAULT_FORMAT, firstServer: 'me' as Side, points };
  const e = matchEvidence(m);

  test('agrees with the stats table', () => {
    const s = computeStats(m);
    (['me', 'opp'] as const).forEach((side) => {
      const x = e[side];
      expect(r(x.firstIn.deuce.made + x.firstIn.ad.made, x.firstIn.deuce.total + x.firstIn.ad.total)).toEqual(s[side].firstServeIn);
      expect(r(x.serveWon.deuce.made + x.serveWon.ad.made, x.serveWon.deuce.total + x.serveWon.ad.total)).toEqual(s[side].servicePointsWon);
      expect(x.secondWon).toEqual(s[side].secondServePointsWon);
      expect(x.returnWon).toEqual(s[side].returnPointsWon);
      expect(x.breakWon).toEqual(s[side].breakPointsWon);
      expect(x.breakSaved).toEqual(s[side].breakPointsSaved);
      expect(x.lost.unforced).toBe(s[side].unforcedErrors);
    });
    const lost = Object.values(e.me.lost).reduce((a, b) => a + b, 0);
    expect(lost).toBe(s.opp.pointsWon);
    expect(e.me.rally.short.total + e.me.rally.medium.total + e.me.rally.long.total).toBe(points.length);
    expect(e.me.early.total + e.me.late.total).toBe(points.length);
  });

  test('adds up across matches', () => {
    const two = sumEvidence([e, e]) as Evidence;
    expect(two.matches).toBe(2);
    expect(two.me.secondWon.total).toBe(2 * e.me.secondWon.total);
    expect(two.pressure.serve.other.total).toBe(2 * e.pressure.serve.other.total);
    expect(sumEvidence([])).toBeNull();
  });

  test('how points were lost: video misses are kept apart from judged errors', () => {
    const x = matchEvidence({
      format: DEFAULT_FORMAT,
      firstServer: 'me',
      points: [
        { id: '1', winner: 'opp', auto: { method: 'out', confidence: 0.9 } },
        { id: '2', winner: 'opp', serve: 'double' },
        { id: '3', winner: 'opp' },
        { id: '4', winner: 'opp', outcome: 'forcedError' },
      ],
    });
    expect(x.me.lost).toEqual({ doubleFault: 1, unforced: 0, forced: 1, error: 1, beaten: 0, unknown: 1 });
    expect(x.me.unforcedShare.total).toBe(0); // too much is unknown to give a share
  });

  test('shots from video: depth, misses and serve direction', () => {
    const shot = (patch: Partial<PlayerShot>): PlayerShot => ({ pointIndex: 0, t: 1, by: 'me', kind: 'rally', depthM: 11, acrossM: 0, call: { call: 'in', marginM: 1 }, kmh: null, ...patch });
    const x = matchEvidence(m, {
      rallyLengths: {},
      shots: [
        shot({}),
        shot({ depthM: 7 }),
        shot({ depthM: 12.8, call: { call: 'out', marginM: -0.9 } }),
        shot({ depthM: 9, acrossM: -5, call: { call: 'out', marginM: -0.9 } }),
        shot({ kind: 'serve', court: 'ad', direction: 'wide', depthM: 5 }),
        shot({ by: 'opp' }),
      ],
    });
    expect(x.me.deep).toEqual(r(1, 2));
    expect(x.me.missedLong).toEqual(r(1, 2));
    expect(x.me.serveDirection.ad).toEqual({ wide: 1, body: 0, T: 0 });
    expect(x.opp.deep).toEqual(r(1, 1));
  });

  test('a score full of unchecked guesses is not used', () => {
    const guessed = points.map((p, i) => (i % 2 ? { ...p, auto: { method: 'noBounce', confidence: 0.4 } } : p));
    const x = matchEvidence({ ...m, points: guessed });
    expect(isReliable(x)).toBe(false);
    expect(findInsights({ ...x, me: { ...x.me, secondIn: r(1, 60) } }, OPTIONS)).toEqual([]);
  });

  test('no-ad deciding points belong to neither side, but still count', () => {
    const noAd = { ...DEFAULT_FORMAT, noAd: true };
    const pts: Point[] = ['me', 'opp', 'me', 'opp', 'me', 'opp', 'me'].map((winner, i) => ({ id: `${i}`, winner: winner as Side }));
    const x = matchEvidence({ format: noAd, firstServer: 'me', points: pts });
    expect(x.me.serveWon).toEqual({ deuce: r(3, 3), ad: r(0, 3), either: r(1, 1) });
    expect(allCourts(x.me.serveWon)).toEqual(r(4, 7));
  });

  test('auto-scored "first" serves are unknown, not first serves in', () => {
    const auto = points.map((p) => ({ ...p, serve: 'first' as const, autoDetected: true, auto: { method: 'winner', confidence: 0.9 } }));
    const x = matchEvidence({ ...m, points: auto });
    expect(allCourts(x.me.firstIn).total).toBe(0);
    expect(computeStats({ ...m, points: auto }).me.firstServeIn.total).toBe(0);
    expect(x.rallyEstimated).toBe(points.length);
  });

  test('doubles: a ball in the tramlines is not wide', () => {
    const out: PlayerShot = { pointIndex: 0, t: 1, by: 'me', kind: 'rally', depthM: 12.4, acrossM: 5.4, call: { call: 'out', marginM: -0.5 }, kmh: null };
    const video = { rallyLengths: {}, shots: [out] };
    expect(matchEvidence({ ...m, kind: 'doubles' }, video).me.missedLong).toEqual(r(1, 1));
    expect(matchEvidence({ ...m, kind: 'singles' }, video).me.missedLong).toEqual(r(0, 1));
  });

  test('rally buckets', () => expect([1, 4, 5, 8, 9].map(rallyBucket)).toEqual(['short', 'short', 'medium', 'medium', 'long']));
});

describe('takeaways', () => {
  test('each pattern is named, with its counts and a drill', () => {
    expect(only(me({ firstIn: { deuce: r(20, 40), ad: r(10, 40), either: none() } }))).toMatchObject({ id: 'first-serve', kind: 'focus', strength: 'clear', detail: '38% (30 of 80) landed in. Your goal is 60%.', drills: ['First serves — ad side'] });
    expect(only(me({ firstIn: { deuce: r(35, 40), ad: r(35, 40), either: none() } })).kind).toBe('strength');
    expect(only(me({ secondIn: r(20, 30) }))).toMatchObject({ id: 'double-faults', detail: '10 of your 30 second serves missed. Aim for one in ten or fewer.' });
    expect(only(me({ serveWon: { deuce: r(30, 40), ad: r(15, 40), either: none() } })).title).toMatch(/ad side/);
    expect(only(me({ rally: { short: r(40, 60), medium: r(10, 30), long: r(5, 20) } }))).toMatchObject({ id: 'rally-length', kind: 'focus' });
    expect(only(me({ rally: { short: r(15, 60), medium: r(20, 30), long: r(15, 20) } })).kind).toBe('strength');
    expect(only(me({ early: r(40, 60), late: r(20, 60) }))).toMatchObject({ id: 'halves', kind: 'focus' });
    expect(only(me({ early: r(20, 60), late: r(40, 60) })).kind).toBe('strength');
    expect(only(me({ missedLong: r(18, 20) })).title).toMatch(/long/);
    expect(only(me({ missedLong: r(2, 20) })).title).toMatch(/wide/);
    expect(only(me({ serveDirection: { deuce: { wide: 18, body: 1, T: 1 }, ad: { wide: 0, body: 0, T: 0 } } })).detail).toBe('18 of 20 serves that landed in on the deuce side went out wide.');
  });

  test('compared with the player across the net', () => {
    // Second serves are compared only when they landed in; here they all did.
    const landed = (key: string, x: Ratio) => (key === 'secondWon' ? { secondIn: r(x.total, x.total) } : {});
    const versus = (key: 'secondWon' | 'unforcedShare' | 'deep', mine: Ratio, theirs: Ratio) =>
      only(blank({ me: { ...emptySideEvidence(), [key]: mine, ...landed(key, mine) }, opp: { ...emptySideEvidence(), [key]: theirs, ...landed(key, theirs) } }));
    expect(versus('secondWon', r(8, 40), r(24, 40)).detail).toBe('When your second serve landed in, you won 20% (8 of 40); Alex won 60% (24 of 40).');
    expect(versus('secondWon', r(24, 40), r(8, 40)).kind).toBe('strength');
    expect(versus('unforcedShare', r(30, 40), r(10, 40)).kind).toBe('focus');
    expect(versus('unforcedShare', r(10, 40), r(30, 40)).kind).toBe('strength');
    expect(versus('deep', r(10, 60), r(35, 60)).kind).toBe('focus');
    expect(versus('deep', r(35, 60), r(10, 60)).kind).toBe('strength');
  });

  test('pressure', () => {
    const split = (made: number) => ({ serve: { pressure: r(made, 40), other: r(120, 200) }, receive: { pressure: none(), other: none() } });
    expect(only(blank({ pressure: split(10) }))).toMatchObject({ id: 'pressure', kind: 'focus' });
    expect(only(blank({ pressure: split(38) })).kind).toBe('strength');
  });

  test('estimated rally lengths give no advice', () => {
    const e = me({ rally: { short: r(40, 60), medium: r(10, 30), long: r(5, 20) } });
    expect(findInsights({ ...e, rallyEstimated: 1 }, OPTIONS)).toEqual([]);
  });

  test('double faults alone are not "your second serve is being attacked"', () => {
    const e = blank({ me: { ...emptySideEvidence(), secondWon: r(20, 60), secondIn: r(40, 60) }, opp: { ...emptySideEvidence(), secondWon: r(30, 60), secondIn: r(60, 60) } });
    expect(findInsights(e, OPTIONS).map((i) => i.id)).toEqual(['double-faults']);
  });

  test('pressure: silent whenever the clutch card calls it luck', () => {
    const split = { serve: { pressure: r(18, 40), other: r(120, 200) }, receive: { pressure: none(), other: none() } };
    const { verdict, z } = clutchFrom(split);
    expect(verdict).toBe('unclear');
    expect(z).toBeLessThan(-1.645);
    expect(findInsights(blank({ pressure: split }), OPTIONS)).toEqual([]);
  });

  test('small samples and small gaps say nothing', () => {
    expect(findInsights(me({ secondIn: r(2, 6), serveWon: { deuce: r(9, 9), ad: r(0, 9), either: none() } }), OPTIONS)).toEqual([]);
    expect(findInsights(me({ serveWon: { deuce: r(22, 40), ad: r(20, 40), either: none() }, secondIn: r(30, 30) }), OPTIONS)).toEqual([]);
  });

  test('surest first; drills are unique, real, and only for things to work on', () => {
    const all = findInsights(me({ secondIn: r(10, 30), firstIn: { deuce: r(18, 40), ad: r(18, 40), either: none() }, missedLong: r(2, 20) }), OPTIONS);
    expect(all.map((i) => i.z)).toEqual([...all.map((i) => i.z)].sort((a, b) => b - a));
    const drills = suggestedDrills(all);
    expect(drills[0].drill).toBe('Second serves (kick)');
    expect(new Set(drills.map((d) => d.drill)).size).toBe(drills.length);
    drills.forEach((d) => expect(DRILL_TEMPLATES.map((t) => t.name)).toContain(d.drill));
  });

  test('two equal players with no patterns are rarely told about a clear one', () => {
    const rnd = lcg(2024);
    let withClear = 0;
    let watch = 0;
    const N = 400;
    for (let k = 0; k < N; k++) {
      const found = findInsights(matchEvidence({ format: DEFAULT_FORMAT, firstServer: 'me', points: evenMatch(rnd) }), OPTIONS).filter((i) => i.id !== 'double-faults');
      if (found.some((i) => i.strength === 'clear')) withClear += 1;
      watch += found.filter((i) => i.strength === 'watch').length;
    }
    expect(withClear / N).toBeLessThan(0.15);
    expect(watch / N).toBeLessThan(1);
  });
});

describe('trends', () => {
  const withFirst = (rates: number[], total = 60): Evidence[] => rates.map((x) => me({ firstIn: { deuce: r(Math.round(x * total), total), ad: none(), either: none() } }));
  const first = (e: Evidence[]) => findTrends(e)[0];

  test('a real climb, a real slide, and ordinary wobble', () => {
    expect(first(withFirst([0.45, 0.47, 0.44, 0.46, 0.62, 0.64, 0.61, 0.63])).direction).toBe('improving');
    expect(first(withFirst([0.62, 0.64, 0.61, 0.63, 0.45, 0.47, 0.44, 0.46])).direction).toBe('slipping');
    expect(first(withFirst([0.4, 0.7, 0.45, 0.65, 0.75, 0.42, 0.7, 0.55])).direction).toBe('steady');
  });

  test('fewer unforced errors is an improvement', () => {
    const e = [40, 42, 41, 15, 14, 16].map((x) => me({ unforcedShare: r(x, 60) }));
    expect(findTrends(e).find((t) => t.metric.id === 'unforcedErrors')?.direction).toBe('improving');
  });

  test('too little data is said out loud', () => {
    expect(describeTrend(first(withFirst([0.5, 0.6])))).toBe('Needs 6 matches with this recorded; you have 2.');
    expect(describeTrend(first([]))).toBe('Not recorded yet.');
    expect(describeTrend(first(withFirst([0.45, 0.47, 0.44, 0.62, 0.64, 0.61])))).toMatch(/^62% in your last 3 matches, 45% before\. That is a real change/);
    expect(describeTrend(first(withFirst([0.5, 0.5, 0.5, 0.5, 0.5, 0.5])))).toMatch(/normal ups and downs/);
  });

  test('enough matches but too few points: blames the points, not the matches', () => {
    const t = findTrends(Array.from({ length: 8 }, () => me({ breakWon: r(1, 2) }))).find((x) => x.metric.id === 'breakPoints');
    expect(t && describeTrend(t)).toBe('Too few of these points so far to compare.');
  });

  test('matches full of guesses are left out', () => {
    expect(first(withFirst([0.5, 0.5]).map((e) => ({ ...e, unsure: 80 }))).values).toEqual([]);
  });

  test('variation between matches', () => {
    expect(overdispersion([[r(30, 60), r(30, 60)]])).toBe(1);
    expect(overdispersion([[r(10, 60), r(50, 60)]])).toBeGreaterThan(10);
    expect(overdispersion([[r(5, 5)], []])).toBe(1);
  });

  test('steady players are rarely told they changed', () => {
    const rnd = lcg(7);
    let told = 0;
    for (let k = 0; k < 500; k++) {
      // Same player throughout, whose true rate moves with the opponent (±10 points).
      const e = Array.from({ length: 10 }, () => {
        const p = 0.5 + (rnd() - 0.5) * 0.2;
        return me({ firstIn: { deuce: r(Array.from({ length: 60 }, rnd).filter((x) => x < p).length, 60), ad: none(), either: none() } });
      });
      if (first(e).direction !== 'steady') told += 1;
    }
    expect(told / 500).toBeLessThan(0.12);
  });
});

test('every metric on screen has an explanation', () => {
  TREND_METRICS.forEach((m) => expect(GLOSSARY[m.id]).toBeDefined());
  Object.values(GLOSSARY).forEach((g) => {
    expect(g.what.length).toBeGreaterThan(20);
    expect(g.how.length).toBeGreaterThan(15);
  });
});
