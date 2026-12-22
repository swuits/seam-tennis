import {
  addAttempt,
  DRILL_TEMPLATES,
  drillFromTemplate,
  playStreak,
  sessionMinutes,
  summariseDrill,
  undoAttempt,
  weeklyProgress,
  weekStart,
  winLossRecord,
} from '../practice';
import { DEFAULT_FORMAT, DEFAULT_GOALS, Match, PracticeSession, Point } from '../types';
import {
  buildReel,
  estimateSpeed,
  formatClock,
  locate,
  reelDuration,
  reelPosition,
  SPEED_PRESETS,
  totalDuration,
} from '../video';

const seg = (index: number, offset: number, duration?: number) => ({ index, uri: `seg-${index}`, offset, duration });

describe('segment timeline', () => {
  const segments = [seg(1, 120, 120), seg(0, 0, 120), seg(2, 240.5, 30)];

  test('locates the right segment and local time', () => {
    expect(locate(segments, 10)).toEqual({ segment: segments[1], localT: 10 });
    expect(locate(segments, 130)?.segment.index).toBe(1);
    expect(locate(segments, 130)?.localT).toBeCloseTo(10);
    expect(locate(segments, 999)?.localT).toBe(30);
    expect(locate([], 5)).toBeNull();
    expect(locate([seg(0, 0)], 50)?.localT).toBe(50);
  });

  test('total duration', () => {
    expect(totalDuration(segments)).toBeCloseTo(270.5);
  });
});

describe('highlight reel', () => {
  const points: Point[] = [
    { id: 'a', winner: 'me', startT: 10, endT: 20 },
    { id: 'b', winner: 'opp', startT: 21, endT: 30 },
    { id: 'c', winner: 'me' },
    { id: 'd', winner: 'me', startT: 60, endT: 70 },
  ];

  test('merges overlapping clips and skips untimed points', () => {
    const reel = buildReel(points);
    expect(reel).toEqual([
      { start: 9, end: 31.5, points: [0, 1] },
      { start: 59, end: 71.5, points: [3] },
    ]);
    expect(reelDuration(reel)).toBeCloseTo(35);
  });

  test('filters (e.g. only my winners)', () => {
    expect(buildReel(points, { filter: (p) => p.winner === 'opp' })).toEqual([{ start: 20, end: 31.5, points: [1] }]);
  });

  test('reel position jumps over dead time', () => {
    const reel = buildReel(points);
    expect(reelPosition(reel, 0)).toBe(9);
    expect(reelPosition(reel, 15)).toBe(15);
    expect(reelPosition(reel, 40)).toBe(59);
    expect(reelPosition(reel, 80)).toBeNull();
  });
});

describe('shot speed', () => {
  test('a 120 mph serve takes about 0.4 s to the box', () => {
    const p = SPEED_PRESETS.serve;
    const est = estimateSpeed(p.distanceM, 0.4, 60, p.peakFactor);
    expect(est?.avgKmh).toBeCloseTo(170.1, 0);
    expect(est?.peakMph).toBeGreaterThan(120);
    expect(est?.peakMph).toBeLessThan(130);
    const [lo, hi] = est!.rangeMph;
    expect(lo).toBeLessThan(est!.peakMph);
    expect(hi).toBeGreaterThan(est!.peakMph);
  });

  test('rejects nonsense input', () => {
    expect(estimateSpeed(0, 1)).toBeNull();
    expect(estimateSpeed(10, 0)).toBeNull();
    expect(estimateSpeed(10, -1)).toBeNull();
  });

  test('very short intervals still return a range', () => {
    expect(estimateSpeed(10, 0.01, 30)?.rangeMph[1]).toBeGreaterThan(0);
  });

  test('formatClock', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(75.9)).toBe('1:15');
    expect(formatClock(3725)).toBe('1:02:05');
    expect(formatClock(-3)).toBe('0:00');
  });
});

describe('drills', () => {
  test('summary, streaks, target and undo', () => {
    let d = drillFromTemplate(DRILL_TEMPLATES[0], 'd1');
    expect(summariseDrill(d)).toMatchObject({ total: 0, rate: null, onTarget: null });
    [true, true, false, true, true, true, false].forEach((ok) => {
      d = addAttempt(d, { ok });
    });
    const s = summariseDrill(d);
    expect(s).toMatchObject({ made: 5, total: 7, bestStreak: 3, onTarget: true });
    expect(s.rate).toBeCloseTo(5 / 7);
    d = undoAttempt(d);
    expect(d.attempts).toHaveLength(6);
  });
});

const now = new Date('2026-12-23T15:00:00'); // Wednesday
const match = (createdAt: string, points: Point[]): Match => ({
  id: createdAt,
  kind: 'singles',
  myName: 'Me',
  opponentName: 'Opp',
  format: { ...DEFAULT_FORMAT, bestOf: 1 },
  firstServer: 'me',
  points,
  status: 'finished',
  createdAt,
  updatedAt: createdAt,
  video: [],
  comments: [],
});
const session = (startedAt: string, endedAt?: string): PracticeSession => ({
  id: startedAt,
  title: 'Practice',
  startedAt,
  endedAt,
  drills: [],
  video: [],
  updatedAt: startedAt,
});

describe('weekly goals and streaks', () => {
  test('week starts Monday', () => {
    expect(weekStart(now).getDay()).toBe(1);
    expect(weekStart(now).getDate()).toBe(21);
  });

  test('weekly progress counts this week only', () => {
    const points: Point[] = Array.from({ length: 24 }, (_, i) => ({ id: String(i), winner: 'me', serve: i % 2 ? 'first' : 'second' }));
    const progress = weeklyProgress(
      DEFAULT_GOALS,
      [match('2026-12-22T10:00:00', points), match('2026-12-10T10:00:00', points)],
      [session('2026-12-23T09:00:00', '2026-12-23T10:30:00'), session('2026-12-01T09:00:00', '2026-12-01T10:00:00')],
      now,
    );
    expect(progress.matches).toBe(1);
    expect(progress.minutes).toBe(16 + 90);
    expect(progress.matchesPct).toBe(1);
    expect(progress.firstServePct).toBeCloseTo(0.5);
    expect(progress.minutesPct).toBeCloseTo(106 / 180);
  });

  test('zero goals do not divide by zero', () => {
    const p = weeklyProgress({ weeklyMinutes: 0, weeklyMatches: 0, firstServePct: 0.6 }, [], [], now);
    expect(p).toMatchObject({ minutesPct: 0, matchesPct: 0, firstServePct: null });
  });

  test('play streak counts consecutive days', () => {
    expect(playStreak([], [session('2026-12-23T08:00:00'), session('2026-12-22T08:00:00'), session('2026-12-20T08:00:00')], now)).toBe(2);
    expect(playStreak([match('2026-12-22T08:00:00', [])], [], now)).toBe(1);
    expect(playStreak([], [], now)).toBe(0);
  });

  test('session minutes for a live session use now', () => {
    expect(sessionMinutes(session('2026-12-23T14:30:00'), now)).toBe(30);
  });

  test('win/loss record', () => {
    const win = match('a', Array.from({ length: 24 }, (_, i) => ({ id: String(i), winner: 'me' as const })));
    const loss = match('b', Array.from({ length: 24 }, (_, i) => ({ id: String(i), winner: 'opp' as const })));
    expect(winLossRecord([win, loss, match('c', [])])).toEqual({ wins: 1, losses: 1 });
  });
});
