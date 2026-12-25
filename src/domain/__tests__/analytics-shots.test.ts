import { depthZone, matchShots, PlayerShot, summariseShots } from '../analytics/shots';
import { currentServer, initialState, applyPoint } from '../scoring';
import { DEFAULT_FORMAT, Point, Side, otherSide } from '../types';
import { HALF_LENGTH, serveCall, VisionBounce } from '../vision';

const lcg = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

interface TrueShot {
  t: number;
  by: Side;
  kind: 'serve' | 'rally';
  depthM: number;
  acrossM: number;
}

interface Noise {
  /** Share of bounces Vision never sees. */
  miss: number;
  /** Extra bounces per point at random places (a racket hit read as a bounce, a shadow). */
  ghosts: number;
  /** Position error, metres. */
  jitter: number;
}

/** A singles match filmed from behind one baseline, where we know who hit every ball. */
function simulate(seed: number, noise: Noise, startNear: Side = 'me', games = 14) {
  const rnd = lcg(seed);
  const points: Point[] = [];
  const bounces: VisionBounce[] = [];
  const shots: { t: number; side: 'near' | 'far' }[] = [];
  const truth: TrueShot[] = [];
  let state = initialState(DEFAULT_FORMAT, 'me');
  let near: Side = startNear;
  let t = 10;
  let gamesDone = 0;
  const j = () => (rnd() - 0.5) * 2 * noise.jitter;
  const see = (time: number, x: number, y: number, kmh: number | null, distanceM = 18) => {
    if (rnd() < noise.miss) return;
    bounces.push({ t: time, img: [0, 0], court: [x + j(), y + j()], rallyCall: 'in', marginM: 1, speed: kmh ? { kmh, hitT: time - 0.6, distanceM } : null });
  };
  const land = (time: number, by: Side, kind: 'serve' | 'rally', depthM: number, acrossM: number, kmh: number | null) => {
    const isNear = by === near;
    truth.push({ t: time, by, kind, depthM, acrossM });
    see(time, (isNear ? 1 : -1) * acrossM, (isNear ? -1 : 1) * depthM, kmh);
  };
  while (gamesDone < games && !state.winner) {
    const server = currentServer(state);
    const deuce = (state.game.me + state.game.opp) % 2 === 0;
    const startT = t;
    let hitter = server;
    const boxSide = deuce ? -1 : 1; // into the box diagonally opposite
    shots.push({ t, side: hitter === near ? 'near' : 'far' });
    land(t + 0.6, hitter, 'serve', 4 + rnd() * 2, boxSide * (0.4 + rnd() * 3.3), server === 'me' ? 150 : 120);
    const rally = Math.floor(rnd() * 6);
    for (let k = 0; k < rally; k++) {
      t += 1.4;
      hitter = otherSide(hitter);
      shots.push({ t, side: hitter === near ? 'near' : 'far' });
      land(t + 0.8, hitter, 'rally', 6 + rnd() * 5.5, (rnd() - 0.5) * 7, 90);
    }
    for (let g = 0; g < noise.ghosts; g++) if (rnd() < 0.5) see(startT + rnd() * 6, (rnd() - 0.5) * 10, (rnd() - 0.5) * 26, 229.7);
    const winner: Side = rnd() < 0.5 ? 'me' : 'opp';
    points.push({ id: `p${points.length}`, winner, startT: startT - 0.2, endT: t + 1.6 });
    state = applyPoint(state, DEFAULT_FORMAT, winner);
    if (state.lastEvent !== 'point') gamesDone += 1;
    if (state.changeEnds) near = otherSide(near);
    t += 20;
  }
  return { match: { kind: 'singles' as const, format: DEFAULT_FORMAT, firstServer: 'me' as Side, points }, vision: { bounces, shots }, truth };
}

const correct = (shots: readonly PlayerShot[], truth: readonly TrueShot[]): number =>
  shots.filter((s) => truth.some((x) => Math.abs(x.t - s.t) < 0.05 && x.by === s.by && x.kind === s.kind)).length;

describe('matchShots', () => {
  test.each(['me', 'opp'] as Side[])('perfect tracking: every shot goes to the right player (%s starts near)', (start) => {
    const { match, vision, truth } = simulate(3, { miss: 0, ghosts: 0, jitter: 0 }, start);
    const r = matchShots(match, vision);
    expect(r.quality.endsKnown).toBe(true);
    expect(r.quality.endVotes.disagree).toBe(0);
    expect(r.shots.length).toBe(truth.length);
    expect(correct(r.shots, truth)).toBe(truth.length);
    r.shots.forEach((s) => {
      const real = truth.find((x) => Math.abs(x.t - s.t) < 0.05) as TrueShot;
      expect(s.depthM).toBeCloseTo(real.depthM);
      expect(s.acrossM).toBeCloseTo(real.acrossM);
    });
  });

  test('realistic tracking (30% missed, ghosts, 25 cm error): at least 90% of shots shown are right', () => {
    let shown = 0;
    let right = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { match, vision, truth } = simulate(seed * 101, { miss: 0.3, ghosts: 1, jitter: 0.25 });
      const r = matchShots(match, vision);
      expect(r.quality.endsKnown).toBe(true);
      const by = (x: { t: number; by: Side }) => truth.some((k) => Math.abs(k.t - x.t) < 0.05 && k.by === x.by);
      const real = r.shots.filter((s) => truth.some((k) => Math.abs(k.t - s.t) < 0.05));
      shown += real.length;
      right += real.filter(by).length;
    }
    expect(right / shown).toBeGreaterThan(0.9);
  });

  test('noise alone never gives shots to a player', () => {
    let claimed = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { match, vision } = simulate(seed * 77, { miss: 0, ghosts: 0, jitter: 0 });
      const rnd = lcg(seed);
      const bounces = vision.bounces.map((b) => ({ ...b, court: [(rnd() - 0.5) * 11, (rnd() - 0.5) * 24] as [number, number] }));
      if (matchShots(match, { ...vision, bounces }).quality.endsKnown) claimed += 1;
    }
    expect(claimed).toBeLessThanOrEqual(4);
  });

  test('impossible speeds are dropped, possible ones kept', () => {
    const { match, vision } = simulate(5, { miss: 0, ghosts: 0, jitter: 0 });
    const silly = vision.bounces.map((b, i) => (b.speed && i % 5 === 0 ? { ...b, speed: { ...b.speed, kmh: 229.7 } } : b));
    const speeds = matchShots(match, { ...vision, bounces: silly }).shots.map((s) => s.kmh).filter((x): x is number => x !== null);
    expect(speeds.length).toBeGreaterThan(20);
    expect(Math.max(...speeds)).toBeLessThanOrEqual(150);
  });

  test('a fault then a second serve', () => {
    const { match, vision } = simulate(9, { miss: 0, ghosts: 0, jitter: 0 });
    const p = match.points[0];
    const fault: VisionBounce = { t: (p.startT as number) + 0.3, img: [0, 0], court: [-2, -7.2], rallyCall: 'in', marginM: 1, speed: null };
    expect(serveCall(-2, -7.2, true, true).call).toBe('out');
    const later = <T extends { t: number }>(x: T): T => ({ ...x, t: x.t + 8 });
    const shifted = {
      bounces: [fault, ...vision.bounces.map(later)],
      shots: vision.shots.map(later),
    };
    const points = match.points.map((x, i) => ({ ...x, startT: (x.startT as number) + (i ? 8 : 0), endT: (x.endT as number) + 8 }));
    const serves = matchShots({ ...match, points }, shifted).shots.filter((s) => s.pointIndex === 0 && s.kind === 'serve');
    expect(serves.map((s) => s.call.call)).toEqual(['out', 'in']);
    expect(serves[0].direction).toBeUndefined();
    expect(serves[1].court).toBe('deuce');
  });

  test('a ball bouncing twice, or dying at the net, is not a shot', () => {
    const { match, vision } = simulate(4, { miss: 0, ghosts: 0, jitter: 0 });
    const before = matchShots(match, vision).shots.length;
    const twice = vision.bounces.flatMap((b) => [b, { ...b, t: b.t + 0.3 }]);
    expect(matchShots(match, { ...vision, bounces: twice }).shots.length).toBe(before);
    const lastT = Math.max(...vision.bounces.map((b) => b.t));
    const net: VisionBounce = { t: lastT + 0.2, img: [0, 0], court: [0, vision.bounces[vision.bounces.length - 1].court[1] > 0 ? -0.6 : 0.6], rallyCall: 'in', marginM: 1, speed: null };
    expect(matchShots(match, { ...vision, bounces: [...vision.bounces, net] }).shots.length).toBe(before);
  });

  test('no video, no times, no strikes: empty, not a crash', () => {
    const { match, vision } = simulate(4, { miss: 0, ghosts: 0, jitter: 0 });
    const untimed = match.points.map(({ startT: _s, endT: _e, ...p }) => p);
    expect(matchShots({ ...match, points: untimed }, vision)).toMatchObject({ shots: [], rallyLengths: {}, quality: { pointsTimed: 0, endsKnown: false } });
    expect(matchShots(match, { bounces: vision.bounces }).rallyLengths).toEqual({});
  });

  test('rally lengths count both players’ strikes', () => {
    const { match, vision, truth } = simulate(6, { miss: 0, ghosts: 0, jitter: 0 });
    const r = matchShots(match, vision);
    const first = truth.filter((s) => s.t <= (match.points[0].endT as number)).length;
    expect(r.rallyLengths[0]).toBe(first);
  });
});

test('depth zones', () => {
  expect(depthZone(5)).toBe('short');
  expect(depthZone(8)).toBe('middle');
  expect(depthZone(HALF_LENGTH - 0.5)).toBe('deep');
});

describe('summariseShots', () => {
  const serve = (kmh: number | null, by: Side = 'me'): PlayerShot => ({ pointIndex: 0, t: 0, by, kind: 'serve', depthM: 5, acrossM: 1, call: { call: 'in', marginM: 1 }, kmh });
  test('a typical speed is the middle one, so a misread spike does not move it', () => {
    const s = summariseShots([210, 152, 150, 151, 149, 148, 147, 90].map((k) => serve(k)).concat(serve(null), serve(190, 'opp')), 'me');
    expect(s).toEqual({ serves: 9, serveKmh: 149.5, rallyBalls: 0, rallyKmh: null, deep: { made: 0, total: 0 } });
  });
  test('too few speeds: nothing is claimed', () => {
    expect(summariseShots([150, 149, 151, 150, 152, 148, 150].map((k) => serve(k)), 'me')).toMatchObject({ serves: 7, serveKmh: null });
  });
});

describe('faults and deciding points', () => {
  // Three clean service points settle the ends (me near), then the point under test.
  const bounce = (t: number, x: number, y: number): VisionBounce => ({ t, img: [0, 0], court: [x, y], rallyCall: 'in', marginM: 1, speed: null });
  const scenario = (winners: Side[], noAd: boolean, last: (t: number) => VisionBounce[]) => {
    const points: Point[] = winners.map((winner, i) => ({ id: `${i}`, winner, startT: i * 30, endT: i * 30 + 12 }));
    const serves = winners.slice(0, -1).map((_, i) => bounce(i * 30 + 1, i % 2 === 0 ? -2 : 2, -5));
    const bounces = [...serves, ...last((winners.length - 1) * 30)];
    const match = { kind: 'singles' as const, format: { ...DEFAULT_FORMAT, noAd }, firstServer: 'me' as Side, points };
    const index = winners.length - 1;
    return matchShots(match, { bounces, shots: [] }).shots.filter((s) => s.pointIndex === index);
  };
  const FOUR: Side[] = ['me', 'opp', 'me', 'opp', 'me'];

  test('a fault missed by metres is dropped and the second serve is still a serve', () => {
    const shots = scenario(FOUR, false, (t) => [bounce(t + 1, -2, -8.4), bounce(t + 7, -2, -5), bounce(t + 8.6, 1, 9)]);
    expect(shots.map((s) => [s.kind, s.by])).toEqual([['serve', 'me'], ['rally', 'opp']]);
  });

  test('junk before the serve (toss, ball in the air, next court) hides neither the serve nor the ends', () => {
    const junk = (t: number) => [bounce(t + 0.2, 15.6, -12.6), bounce(t + 0.5, 2.8, -22.5), bounce(t + 0.8, -1.3, 11.7)];
    const winners: Side[] = ['me', 'opp', 'me', 'opp', 'me'];
    const points: Point[] = winners.map((winner, i) => ({ id: `${i}`, winner, startT: i * 30, endT: i * 30 + 12 }));
    const bounces = winners.flatMap((_, i) => [...junk(i * 30), bounce(i * 30 + 1.4, i % 2 === 0 ? -2 : 2, -5)]);
    const r = matchShots({ kind: 'singles', format: DEFAULT_FORMAT, firstServer: 'me', points }, { bounces, shots: [] });
    expect(r.quality).toMatchObject({ endsKnown: true, endVotes: { agree: 5, disagree: 0 }, bounces: 20 });
    expect(r.shots.map((s) => [s.kind, s.by])).toEqual(winners.map(() => ['serve', 'me']));
  });

  test('junk on the receiving half just before the serve does not swallow it', () => {
    const shots = scenario(FOUR, false, (t) => [bounce(t + 0.8, 1.3, -11.7), bounce(t + 1.4, -2, -5)]);
    expect(shots.map((s) => [s.t, s.kind])).toEqual([[121.4, 'serve']]);
  });

  test.each([
    ['a second serve after a fault into the net', [[1, -1, 3], [8, -2, -5]]],
    ['a second serve after a fault nobody saw', [[8, -2, -5]]],
    ['a first serve long after the point was started', [[4.6, -2, -5]]],
  ])('%s is still a serve', (_, balls) => {
    const shots = scenario(FOUR, false, (t) => balls.map(([dt, x, y]) => bounce(t + dt, x, y)));
    expect(shots.map((s) => [s.kind, s.by])).toEqual([['serve', 'me']]);
  });

  test('a short ball in the middle of a rally is not a serve', () => {
    const shots = scenario(FOUR, false, (t) => [bounce(t + 4.5, 1, 9), bounce(t + 6, -2, -5)]);
    expect(shots.map((s) => [s.kind, s.by])).toEqual([['rally', 'opp'], ['rally', 'me']]);
  });

  test('start times pressed early still settle the ends', () => {
    const points: Point[] = FOUR.map((winner, i) => ({ id: `${i}`, winner, startT: i * 30, endT: i * 30 + 12 }));
    const bounces = FOUR.map((_, i) => bounce(i * 30 + 6, i % 2 === 0 ? 2 : -2, 5)); // me serving from the far end
    const r = matchShots({ kind: 'singles', format: DEFAULT_FORMAT, firstServer: 'me', points }, { bounces, shots: [] });
    expect(r.quality).toMatchObject({ endsKnown: true, endVotes: { agree: 5, disagree: 0 } });
  });

  test('no-ad deciding point: a serve to either box counts, with no side given', () => {
    const deciding: Side[] = ['me', 'opp', 'me', 'opp', 'me', 'opp', 'me'];
    [-2, 2].forEach((x) => {
      const [s] = scenario(deciding, true, (t) => [bounce(t + 1, x, -5)]);
      expect(s).toMatchObject({ kind: 'serve', by: 'me', call: { call: 'in' } });
      expect(s.court).toBeUndefined();
    });
  });
});
