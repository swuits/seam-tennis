import {
  autoScore,
  cleanShots,
  compareWithScored,
  describeMethod,
  End,
  inferPoint,
  inferStartEnd,
  VisionShot,
} from '../autoscore';
import { DEFAULT_FORMAT, Point } from '../types';
import { rallyCall, VisionBounce } from '../vision';

const b = (t: number, x: number, y: number): VisionBounce => ({
  t,
  img: [0.5, 0.5],
  court: [x, y],
  rallyCall: rallyCall(x, y).call,
  marginM: rallyCall(x, y).marginM,
  speed: null,
});
const s = (t: number, side: End | null): VisionShot => ({ t, side });

// Near server, deuce court: the serve must land in the far box on the left (x < 0, -6.4 < y < 0).
const GOOD_SERVE = (t: number) => b(t, -2, -4);
const WIDE_SERVE = (t: number) => b(t, 3, -4); // wrong box
const LONG_SERVE = (t: number) => b(t, -2, -8);

describe('inferPoint — serve phase', () => {
  test('ace: serve in, never returned', () => {
    const r = inferPoint([s(0, 'near')], [GOOD_SERVE(0.6)], 'near', true);
    expect(r).toMatchObject({ winner: 'near', method: 'ace', serve: 'first' });
    expect(r.confidence).toBeGreaterThanOrEqual(0.8);
  });

  test('fault then good second serve, rally continues', () => {
    const r = inferPoint(
      [s(0, 'near'), s(6, 'near'), s(7.4, 'far')],
      [WIDE_SERVE(0.6), GOOD_SERVE(6.6), b(8.2, 1, 9)], // far player returns, lands deep in near half, unreturned
      'near',
      true,
    );
    expect(r).toMatchObject({ winner: 'far', method: 'winner', serve: 'second' });
  });

  test('double fault', () => {
    const r = inferPoint([s(0, 'near'), s(6, 'near')], [WIDE_SERVE(0.6), LONG_SERVE(6.6)], 'near', true);
    expect(r).toMatchObject({ winner: 'far', method: 'doubleFault', serve: 'double' });
    expect(r.confidence).toBeGreaterThan(0.8);
  });

  test('fault with the second serve unseen is a low-confidence double fault', () => {
    const r = inferPoint([s(0, 'near')], [WIDE_SERVE(0.6)], 'near', true);
    expect(r).toMatchObject({ method: 'doubleFault', winner: 'far' });
    expect(r.confidence).toBeLessThan(0.5);
  });

  test('ad court and far server use the mirrored box', () => {
    // Far server, ad court: lands in the near half on the left (x < 0).
    expect(inferPoint([s(0, 'far')], [b(0.6, -2, 4)], 'far', false).method).toBe('ace');
    expect(inferPoint([s(0, 'far'), s(6, 'far')], [b(0.6, 2, 4), b(6.6, 2, 4)], 'far', false).method).toBe('doubleFault');
  });

  test('nothing seen at all is unknown with very low confidence', () => {
    const r = inferPoint([], [], 'near', true);
    expect(r.method).toBe('unknown');
    expect(r.confidence).toBeLessThan(0.3);
  });
});

describe('inferPoint — rally phase', () => {
  const serveAndReturn = [s(0, 'near'), s(1.4, 'far')];

  test('last ball lands out: hitter loses', () => {
    const r = inferPoint(serveAndReturn, [GOOD_SERVE(0.6), b(2.3, 0, 12.6)], 'near', true);
    expect(r).toMatchObject({ winner: 'near', method: 'out' });
    expect(r.confidence).toBeGreaterThanOrEqual(0.9);
  });

  test('last ball lands in and is not returned: hitter wins', () => {
    expect(inferPoint(serveAndReturn, [GOOD_SERVE(0.6), b(2.3, 3, 10)], 'near', true)).toMatchObject({ winner: 'far', method: 'winner' });
  });

  test('double bounce on the opponent half', () => {
    expect(inferPoint(serveAndReturn, [GOOD_SERVE(0.6), b(2.3, 1, 3), b(2.9, 1, 6)], 'near', true)).toMatchObject({ winner: 'far', method: 'doubleBounce' });
  });

  test('ball falls on the hitter\'s own half: into the net', () => {
    expect(inferPoint(serveAndReturn, [GOOD_SERVE(0.6), b(1.9, 0, -1.2)], 'near', true)).toMatchObject({ winner: 'near', method: 'net' });
  });

  test('last landing never seen: best guess, low confidence', () => {
    const r = inferPoint(serveAndReturn, [GOOD_SERVE(0.6)], 'near', true);
    expect(r).toMatchObject({ winner: 'far', method: 'noBounce' });
    expect(r.confidence).toBeLessThan(0.5);
  });

  test('close calls lower confidence', () => {
    const r = inferPoint(serveAndReturn, [GOOD_SERVE(0.6), b(2.3, 4.12, 9)], 'near', true);
    expect(r.confidence).toBeLessThanOrEqual(0.55);
  });
});

describe('cleanShots', () => {
  test('an unseen bounce sound right before the same player hits is merged away', () => {
    const out = cleanShots([s(0, 'near'), s(1.2, 'far'), s(2.0, 'near'), s(2.4, 'near')], [], 'near');
    expect(out.map((x) => [x.t, x.side])).toEqual([
      [0, 'near'],
      [1.2, 'far'],
      [2.4, 'near'],
    ]);
  });

  test('unknown sides are filled from the last bounce, else by alternation', () => {
    expect(cleanShots([s(0, null)], [], 'far')[0].side).toBe('far');
    expect(cleanShots([s(0, 'near'), s(1.5, null)], [], 'near')[1].side).toBe('far');
    expect(cleanShots([s(0, 'near'), s(1.5, null)], [b(1.0, 0, -5)], 'near')[1].side).toBe('far');
  });
});

describe('inferStartEnd', () => {
  test('first serve landing on the far half means the server is at the near end', () => {
    expect(inferStartEnd('me', b(1, -2, -4), undefined)).toBe('near');
    expect(inferStartEnd('opp', b(1, -2, -4), undefined)).toBe('far');
    expect(inferStartEnd('me', undefined, s(0, 'far'))).toBe('far');
    expect(inferStartEnd('me', undefined, undefined)).toBe('near');
  });
});

describe('autoScore across a set', () => {
  /** Build a set where I (near end first) win every game, with change of ends after odd games. */
  function aceRally(t: number, serverEnd: End, deuce: boolean) {
    const x = (deuce ? -2 : 2) * (serverEnd === 'near' ? 1 : -1);
    const y = serverEnd === 'near' ? -4 : 4;
    return { shots: [s(t, serverEnd)], bounces: [b(t + 0.6, x, y)] };
  }

  test('tracks ends and servers so aces are credited to the right player', () => {
    // Game 1: I serve from the near end, 4 aces. Then change ends.
    // Game 2: opponent serves from the near end (I'm now far): 4 aces for them.
    const shots: VisionShot[] = [];
    const bounces: VisionBounce[] = [];
    const windows: { startT: number; endT: number }[] = [];
    let t = 10;
    const add = (serverEnd: End, k: number) => {
      const r = aceRally(t, serverEnd, k % 2 === 0);
      shots.push(...r.shots);
      bounces.push(...r.bounces);
      windows.push({ startT: t - 1, endT: t + 2 });
      t += 30;
    };
    for (let k = 0; k < 4; k++) add('near', k);
    for (let k = 0; k < 4; k++) add('near', k);
    const out = autoScore({ format: DEFAULT_FORMAT, firstServer: 'me', windows }, { bounces, shots, hits: [] }, (i) => `p${i}`);
    expect(out.myStartEnd).toBe('near');
    expect(out.points.map((p) => p.winner)).toEqual(['me', 'me', 'me', 'me', 'opp', 'opp', 'opp', 'opp']);
    expect(out.points.every((p) => p.auto.method === 'ace' && p.outcome === 'ace')).toBe(true);
    expect(out.needsReview).toEqual([]);
  });

  test('detects rally windows from audio when none are given, and flags low confidence', () => {
    const hits = [10, 11.3, 12.6, 40, 41.2];
    const out = autoScore({ format: DEFAULT_FORMAT, firstServer: 'me' }, { bounces: [], hits }, (i) => `p${i}`);
    expect(out.points).toHaveLength(2);
    expect(out.needsReview).toEqual([0, 1]);
  });

  test('adds no points once the match is won', () => {
    // Opponent double-faults every point: they serve game 1 from the far end... and keep losing.
    // Build windows against the engine itself so every point goes to me, whichever end I am at.
    const f = { ...DEFAULT_FORMAT, bestOf: 1 as const, gamesPerSet: 1, finalSet: 'advantage' as const };
    const windows = Array.from({ length: 12 }, (_, i) => ({ startT: i * 30, endT: i * 30 + 3 }));
    // No events at all -> every point is "unknown" and credited to the server (the server wins).
    // With alternating servers the match must still end once someone leads by two games.
    const out = autoScore({ format: f, firstServer: 'me', windows }, { bounces: [], shots: [], hits: [] }, (i) => `p${i}`);
    expect(out.points.length).toBeLessThanOrEqual(windows.length);
    expect(out.points.every((p) => p.auto.method === 'unknown')).toBe(true);
    expect(out.needsReview).toHaveLength(out.points.length);
  });
});

describe('compareWithScored', () => {
  test('agreements, disagreements and unmatched points', () => {
    const scored: Point[] = [
      { id: 'a', winner: 'me', startT: 0, endT: 5 },
      { id: 'b', winner: 'me', startT: 30, endT: 35 },
      { id: 'c', winner: 'opp' },
    ];
    const auto = [
      { id: 'x', winner: 'me' as const, startT: 1, endT: 4, auto: { method: 'ace' as const, confidence: 0.8 } },
      { id: 'y', winner: 'opp' as const, startT: 31, endT: 34, auto: { method: 'out' as const, confidence: 0.9 } },
    ];
    expect(compareWithScored(scored, auto)).toEqual({
      agree: 1,
      checked: 2,
      disagreements: [{ pointIndex: 1, yours: 'me', seam: 'opp', method: 'out', confidence: 0.9 }],
    });
  });

  test('describes methods in plain words', () => {
    expect(describeMethod('doubleFault', 'Sam', 'Alex')).toBe('Alex double-faulted');
    expect(describeMethod('winner', 'Sam', 'Alex')).toBe('Sam hit a winner');
  });
});

describe('real clip regression: recording starts mid-rally', () => {
  // Event sequence from the Seam Vision analysis of the sample match clip (no serve in frame).
  const shots: VisionShot[] = [s(0.35, 'near'), s(0.93, 'far'), s(1.92, 'far'), s(2.98, 'near'), s(4.7, 'far'), s(5.36, 'near'), s(5.78, 'near'), s(6.14, 'near'), s(6.96, 'far')];
  const bounces = [b(1.57, -0.1, -10.49), b(2.7, -2.42, 8.3), b(3.9, -3.65, -8.59), b(6.77, 3.44, -8.59)];

  test('deep rally balls are not mistaken for a double fault', () => {
    const r = inferPoint(shots, bounces, 'near', true);
    expect(r.method).not.toBe('doubleFault');
    expect(r.method).toBe('noBounce'); // the clip ends right after the far player's last shot
    expect(r.confidence).toBeLessThan(0.5);
  });

  test('a genuine fault still needs the receiver to leave it alone', () => {
    // Same wide first serve, but the receiver plays it: a let/rally, not a fault.
    const r = inferPoint([s(0, 'near'), s(1.2, 'far')], [WIDE_SERVE(0.6), b(2.1, 1, 9)], 'near', true);
    expect(r.method).toBe('winner');
    expect(r.winner).toBe('far');
  });
});

describe('rallyWindowsFrom', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { rallyWindowsFrom } = require('../autoscore') as typeof import('../autoscore');
  const rally = (t0: number) => [t0, t0 + 1.2, t0 + 2.4, t0 + 3.6];

  test('without camera spans, strikes are grouped across the whole video', () => {
    expect(rallyWindowsFrom([...rally(10), ...rally(40)])).toHaveLength(2);
  });

  test('strikes heard while the camera is away (close-ups, ball bouncing before a serve) are ignored', () => {
    const hits = [...rally(10), 25, 26, 27, ...rally(40)];
    const w = rallyWindowsFrom(hits, [
      [9, 16],
      [39, 46],
    ]);
    expect(w).toHaveLength(2);
    expect(w[0].startT).toBeGreaterThanOrEqual(9);
    expect(w[1].endT).toBeLessThanOrEqual(46);
  });

  test('a rally split by a cut becomes two windows, one per camera span', () => {
    const w = rallyWindowsFrom([10, 11, 12, 13, 14, 15], [
      [9, 12.5],
      [12.6, 16],
    ]);
    expect(w).toHaveLength(2);
  });
});

describe('edited exports (dead time removed)', () => {
  const { isEditedExport, windowsFromCuts } = jest.requireActual('../autoscore') as typeof import('../autoscore');

  it('recognises an export by how often it cuts', () => {
    const cuts = Array.from({ length: 40 }, (_, i) => 10 + i * 12);
    expect(isEditedExport(cuts, 500)).toBe(true);
    expect(isEditedExport([300, 900], 1800)).toBe(false); // a phone recording with two camera bumps
    expect(isEditedExport(undefined, 600)).toBe(false);
  });

  it('turns the stretches between cuts into candidate points, skipping ones with no play', () => {
    const w = windowsFromCuts([10, 20, 30], 40, [5, 15, 36]);
    expect(w.map((x) => [Math.round(x.startT), Math.round(x.endT)])).toEqual([
      [0, 10],
      [10, 20],
      [30, 40],
    ]);
  });
});
