import { DEFAULT_FORMAT, Point } from '../types';
import {
  applyH,
  ballTrail,
  containRect,
  HALF_LENGTH,
  HALF_SINGLES,
  rallyCall,
  serveCall,
  shotsByPoint,
  summarizeVision,
  VisionBounce,
} from '../vision';

const bounce = (t: number, x: number, y: number, kmh: number | null = null): VisionBounce => ({
  t,
  img: [0.5, 0.5],
  court: [x, y],
  rallyCall: rallyCall(x, y).call,
  marginM: rallyCall(x, y).marginM,
  speed: kmh === null ? null : { kmh, hitT: t - 0.8, distanceM: 20 },
});

describe('line calls (must mirror seam_vision.geometry)', () => {
  test('rally calls include the line and the ball radius', () => {
    expect(rallyCall(0, 5).call).toBe('in');
    expect(rallyCall(0, -12.5).call).toBe('out');
    expect(rallyCall(HALF_SINGLES + 0.5, 0).call).toBe('out');
    const onLine = rallyCall(HALF_SINGLES + 0.02, 3);
    expect(onLine.call).toBe('close');
    expect(onLine.marginM).toBeGreaterThan(0);
    expect(rallyCall(HALF_SINGLES + 0.5, 0, true).call).toBe('in');
  });

  test.each([
    [true, true, -2, -3, 'in'],
    [true, true, 2, -3, 'out'],
    [true, false, 2, -3, 'in'],
    [false, true, 2, 3, 'in'],
    [false, false, -2, 3, 'in'],
    [true, true, -2, -7.5, 'out'],
    [true, true, -2, 2, 'out'],
  ])('serve near=%s deuce=%s at (%s, %s) is %s', (near, deuce, x, y, expected) => {
    expect(serveCall(x, y, near, deuce).call).toBe(expected);
  });
});

describe('shotsByPoint', () => {
  const pts: Point[] = [
    { id: 'a', winner: 'me', startT: 0, endT: 8 },
    { id: 'b', winner: 'opp', startT: 20, endT: 30 },
    { id: 'c', winner: 'me' },
  ];
  const match = { format: DEFAULT_FORMAT, firstServer: 'me' as const, points: pts };

  test('first bounce is the serve, judged against the right box', () => {
    const vision = {
      bounces: [
        bounce(1, -2, -3, 160), // deuce serve from the near end: correct box
        bounce(2.5, 1, 9, 110),
        bounce(4, 0, -12.6, 120), // long: point ended out
        bounce(21, -2, -3, 150), // second point: ad court, so -2 is the WRONG box
      ],
    };
    const shots = shotsByPoint(match, vision);
    expect(shots).toHaveLength(2);
    expect(shots[0].bounces.map((b) => [b.kind, b.call.call])).toEqual([
      ['serve', 'in'],
      ['rally', 'in'],
      ['rally', 'out'],
    ]);
    expect(shots[0].serveSpeedKmh).toBe(160);
    expect(shots[0].endedOut).toBe(true);
    expect(shots[1].bounces[0].call.call).toBe('out');
  });

  test('bounces are never counted twice and untimed points are skipped', () => {
    const overlapping = { ...match, points: [{ id: 'x', winner: 'me' as const, startT: 0, endT: 5 }, { id: 'y', winner: 'me' as const, startT: 4, endT: 9 }] };
    const shots = shotsByPoint(overlapping, { bounces: [bounce(4.5, 0, -3)] });
    expect(shots).toHaveLength(1);
    expect(shotsByPoint({ ...match, points: [pts[2]] }, { bounces: [bounce(1, 0, 0)] })).toEqual([]);
  });
});

describe('summarizeVision', () => {
  test('in %, close calls, speeds and depth', () => {
    const match = { format: DEFAULT_FORMAT, firstServer: 'me' as const, points: [{ id: 'a', winner: 'me' as const, startT: 0, endT: 10 }] };
    const all = [bounce(1, -2, -3, 170), bounce(2, 1, HALF_LENGTH - 0.5, 100), bounce(3, HALF_SINGLES + 0.05, -4, 90), bounce(4, 0, 13, 80)];
    const s = summarizeVision(shotsByPoint(match, { bounces: all }), all);
    expect(s.bounces).toBe(4);
    expect(s.close).toBe(1);
    expect(s.out).toBe(1);
    expect(s.inPct).toBeCloseTo(2 / 3);
    expect(s.fastestServeKmh).toBe(170);
    expect(s.avgShotKmh).toBeCloseTo((170 + 100 + 90 + 80) / 4);
    expect(s.deepPct).toBeCloseTo(2 / 3);
  });

  test('works without point timing and with nothing at all', () => {
    const all = [bounce(1, 0, 3)];
    expect(summarizeVision([], all).inPct).toBe(1);
    expect(summarizeVision([], [])).toMatchObject({ bounces: 0, inPct: null, avgShotKmh: null, deepPct: null });
  });
});

describe('overlay helpers', () => {
  test('applyH with identity and translation', () => {
    expect(applyH([[1, 0, 0], [0, 1, 0], [0, 0, 1]], 3, 4)).toEqual([3, 4]);
    expect(applyH([[2, 0, 1], [0, 2, 1], [0, 0, 2]], 3, 4)).toEqual([3.5, 4.5]);
  });

  test('ballTrail returns the recent window only', () => {
    const ball: [number, number, number][] = Array.from({ length: 100 }, (_, i) => [i / 30, 0.5, 0.5]);
    const trail = ballTrail(ball, 1, 0.1);
    expect(trail[0][0]).toBeGreaterThanOrEqual(0.9);
    expect(trail[trail.length - 1][0]).toBeLessThanOrEqual(1);
    expect(ballTrail([], 1)).toEqual([]);
  });

  test('containRect letterboxes', () => {
    expect(containRect(400, 400, 1920, 1080)).toEqual({ x: 0, y: 87.5, w: 400, h: 225 });
    expect(containRect(0, 0, 1, 1)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });
});

describe('worker status', () => {
  const { workerState, describeWorker } = jest.requireActual('../vision') as typeof import('../vision');
  const now = Date.parse('2026-12-23T04:30:00Z');
  const beat = (secondsAgo: number, status: 'idle' | 'busy' = 'idle', queued = 0) => ({
    last_seen: new Date(now - secondsAgo * 1000).toISOString(),
    status,
    queued,
  });

  test('fresh heartbeats are online; stale or missing ones are offline', () => {
    expect(workerState(beat(5), now)).toEqual({ kind: 'online', busy: false, queued: 0, ageSec: 5 });
    expect(workerState(beat(31), now).kind).toBe('offline');
    expect(workerState(null, now)).toEqual({ kind: 'offline', lastSeenSec: null });
    expect(workerState({ last_seen: 'garbage', status: 'idle', queued: 0 }, now)).toEqual({ kind: 'offline', lastSeenSec: null });
  });

  test('human-readable descriptions', () => {
    expect(describeWorker(workerState(beat(2), now))).toBe('Worker online · ready');
    expect(describeWorker(workerState(beat(2, 'idle', 2), now))).toBe('Worker online · 2 waiting');
    expect(describeWorker(workerState(beat(2, 'busy'), now))).toBe('Worker busy · analysing a match');
    expect(describeWorker(workerState(beat(2, 'busy', 1), now))).toBe('Worker busy · 1 waiting');
    expect(describeWorker(workerState(beat(600), now))).toBe('Worker offline — last seen 10 min ago');
    expect(describeWorker(workerState(beat(7200), now))).toBe('Worker offline — last seen 2 h ago');
    expect(describeWorker(workerState(null, now))).toBe('Worker offline — it has never connected');
  });
});

describe('shotsByPoint serve sanity check', () => {
  const { shotsByPoint: byPoint } = jest.requireActual('../vision') as typeof import('../vision');
  const match = { format: DEFAULT_FORMAT, firstServer: 'me' as const, points: [{ id: 'a', winner: 'me' as const, startT: 0, endT: 8 }] };
  const deep = bounce(1.5, -0.1, -10.5); // deep in the far half: wrong for a serve

  test('first bounce played by the receiver is a rally ball, not an out serve', () => {
    const shots = [{ t: 0.3, side: 'near' as const }, { t: 1.9, side: 'far' as const }];
    const r = byPoint(match, { bounces: [deep], shots });
    expect(r[0].bounces[0].kind).toBe('rally');
    expect(r[0].bounces[0].call.call).toBe('in');
    expect(r[0].serveSpeedKmh).toBeNull();
  });

  test('without contradicting shots it is still judged as a serve', () => {
    expect(byPoint(match, { bounces: [deep], shots: [{ t: 0.3, side: 'near' as const }] })[0].bounces[0].kind).toBe('serve');
  });
});
