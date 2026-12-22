import { replay } from '../scoring';
import { scoreCall } from '../speech';
import { computeStats, formatPct, headToHead, pct } from '../stats';
import { DEFAULT_FORMAT, Match, Point, Side } from '../types';
import { normalise, parseMatchCommand, parsePracticeCommand } from '../voice';

const p = (winner: Side, extra: Partial<Point> = {}): Point => ({ id: Math.random().toString(36), winner, ...extra });

const match = (points: Point[], extra: Partial<Match> = {}): Match => ({
  id: 'm1',
  kind: 'singles',
  myName: 'Sam',
  opponentName: 'Alex',
  format: { ...DEFAULT_FORMAT, bestOf: 1 },
  firstServer: 'me',
  points,
  status: 'live',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  video: [],
  comments: [],
  ...extra,
});

describe('computeStats', () => {
  test('serve, outcome and break point stats', () => {
    const points: Point[] = [
      p('me', { serve: 'first', outcome: 'ace', startT: 0, endT: 5, rallyLength: 1, autoDetected: true }),
      p('opp', { serve: 'double', outcome: 'doubleFault', startT: 25, endT: 30, autoDetected: true }),
      p('me', { serve: 'second', outcome: 'winner', rallyLength: 7, startT: 50, endT: 70, autoDetected: true }),
      p('opp', { serve: 'first', outcome: 'unforcedError', rallyLength: 3 }),
      p('me', { serve: 'first' }),
    ];
    const s = computeStats(match(points));
    expect(s.me.aces).toBe(1);
    expect(s.me.doubleFaults).toBe(1);
    expect(s.me.winners).toBe(1);
    expect(s.me.unforcedErrors).toBe(1); // opp won on my unforced error
    expect(s.me.firstServeIn).toEqual({ made: 3, total: 5 });
    expect(s.me.firstServePointsWon).toEqual({ made: 2, total: 3 });
    expect(s.me.secondServePointsWon).toEqual({ made: 1, total: 2 });
    expect(s.opp.returnPointsWon).toEqual({ made: 2, total: 5 });
    expect(s.momentum).toEqual([1, 0, 1, 0, 1]);
    expect(s.longestRally).toBe(7);
    expect(s.averageRally).toBeCloseTo(11 / 3);
    expect(s.durationSec).toBe(70);
    expect(s.activePlaySec).toBe(30);
    expect(s.me.longestStreak).toBe(1);
  });

  test('tap-estimated times count for duration but not ball in play', () => {
    const s = computeStats(match([p('me', { startT: 0, endT: 12 }), p('opp', { startT: 12, endT: 40 })]));
    expect(s.durationSec).toBe(40);
    expect(s.activePlaySec).toBeNull();
  });

  test('break points won and saved', () => {
    const points = ['opp', 'opp', 'opp', 'me', 'opp'].map((w) => p(w as Side));
    const s = computeStats(match(points));
    expect(s.opp.breakPointsWon).toEqual({ made: 1, total: 2 });
    expect(s.me.breakPointsSaved).toEqual({ made: 1, total: 2 });
    expect(s.opp.gamesWon).toBe(1);
  });

  test('empty match has no timing', () => {
    const s = computeStats(match([]));
    expect(s.durationSec).toBeNull();
    expect(s.averageRally).toBeNull();
    expect(formatPct(s.me.firstServeIn)).toBe('—');
    expect(pct({ made: 1, total: 4 })).toBe(0.25);
    expect(formatPct({ made: 2, total: 3 })).toBe('67%');
  });
});

describe('headToHead', () => {
  test('counts finished matches only', () => {
    const win = match(Array.from({ length: 24 }, () => p('me')), { createdAt: '2026-12-02' });
    const loss = match(Array.from({ length: 24 }, () => p('opp')), { createdAt: '2026-12-05' });
    const unfinished = match([p('me')]);
    expect(headToHead([win, loss, unfinished])).toEqual({
      played: 2,
      wins: 1,
      losses: 1,
      setsWon: 1,
      setsLost: 1,
      lastPlayed: '2026-12-05',
    });
  });
});

describe('scoreCall', () => {
  const names = { me: 'Sam', opp: 'Alex' };
  const call = (seq: Side[], format = DEFAULT_FORMAT): string =>
    scoreCall(replay(format, 'me', seq.map((w) => p(w))).state, format, names);

  test('calls server score first', () => {
    expect(call([])).toBe('Sam to serve. Love all.');
    expect(call(['me'])).toBe('Fifteen love.');
    expect(call(['opp'])).toBe('Love fifteen.');
    expect(call(['me', 'opp'])).toBe('Fifteen all.');
  });

  test('deuce, advantage, game, set and match', () => {
    const deuce: Side[] = ['me', 'me', 'me', 'opp', 'opp', 'opp'];
    expect(call(deuce)).toBe('Deuce.');
    expect(call([...deuce, 'opp'])).toBe('Advantage Alex.');
    expect(call(['me', 'me', 'me', 'me'])).toBe('Game, Sam. 1 0, Sam. Change ends.');
    const set: Side[] = Array.from({ length: 24 }, () => 'me');
    expect(call(set)).toBe('Set, Sam. 6-0.');
    const f = { ...DEFAULT_FORMAT, bestOf: 1 as const };
    expect(call(set, f)).toBe('Game, set and match, Sam. 6-0.');
    // Second game: from 0-40 down to advantage for the receiver.
    const comeback: Side[] = ['me', 'me', 'me', 'me', 'opp', 'opp', 'opp', 'me', 'me', 'me', 'me'];
    expect(call(comeback)).toBe('Advantage Sam.');
  });

  test('tiebreak calls', () => {
    const sixAll: Side[] = [];
    for (let i = 0; i < 6; i++) sixAll.push(...(['me', 'me', 'me', 'me', 'opp', 'opp', 'opp', 'opp'] as Side[]));
    expect(call(sixAll)).toBe('Game, Alex. 6 all. Tiebreak.');
    expect(call([...sixAll, 'me'])).toBe('1 0, Sam.');
    expect(call([...sixAll, 'me', 'opp'])).toBe('1 all.');
  });

  test('no-ad deciding point', () => {
    const f = { ...DEFAULT_FORMAT, noAd: true };
    expect(call(['me', 'me', 'me', 'opp', 'opp', 'opp'], f)).toBe('Deuce, deciding point.');
  });
});

describe('voice commands', () => {
  test('normalise strips punctuation and apostrophes', () => {
    expect(normalise("  What's the SCORE?! ")).toBe('whats the score');
  });

  test.each([
    ['my point', { type: 'point', winner: 'me' }],
    ['Point me!', { type: 'point', winner: 'me' }],
    ['their point', { type: 'point', winner: 'opp' }],
    ['their point unforced error', { type: 'point', winner: 'opp', outcome: 'unforcedError' }],
    ['my point, ace', { type: 'point', winner: 'me', outcome: 'ace' }],
    ['point Alex', { type: 'point', winner: 'opp' }],
    ['alex winner', { type: 'point', winner: 'opp', outcome: 'winner' }],
    ['fault', { type: 'fault' }],
    ['undo', { type: 'undo' }],
    ["what's the score", { type: 'score' }],
    ['let', { type: 'let' }],
    ['pause', { type: 'pause' }],
    ['resume', { type: 'resume' }],
  ])('match: %s', (input, expected) => {
    expect(parseMatchCommand(input, 'Alex')).toEqual(expected);
  });

  test('ignores chatter', () => {
    expect(parseMatchCommand('nice weather today')).toBeNull();
    expect(parseMatchCommand('')).toBeNull();
    // "pointless" must not be read as a point
    expect(parseMatchCommand('that was pointless')).toBeNull();
  });

  test.each([
    ['in', 'make'],
    ['good one', 'make'],
    ['out', 'miss'],
    ['into the net', 'miss'],
    ['undo', 'undo'],
  ])('practice: %s', (input, type) => {
    expect(parsePracticeCommand(input)?.type).toBe(type);
  });

  test('practice ignores chatter', () => {
    expect(parsePracticeCommand('')).toBeNull();
    expect(parsePracticeCommand('hello there')).toBeNull();
  });
});
