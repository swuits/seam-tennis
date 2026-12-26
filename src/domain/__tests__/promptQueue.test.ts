import { DetectedPoint } from '../detection/points';
import { answer, ask, dropReplayed, EMPTY_QUEUE, isDoubleTap, needsReminder, remind, scoreAfter } from '../detection/promptQueue';
import { replay } from '../scoring';
import { DEFAULT_FORMAT, MatchFormat, Side } from '../types';
import { parseMatchCommand } from '../voice';

const point = (startT: number): DetectedPoint => ({ startT, endT: startT + 8, hits: 6, rallyEstimate: 3, confidence: 1, hadFault: false });
const T = 1_000_000;

test('a second rally waits its turn instead of replacing the first question', () => {
  let q = ask(EMPTY_QUEUE, point(10), T);
  q = ask(q, point(40), T + 30_000);
  expect(q.waiting.map((p) => p.startT)).toEqual([10, 40]);
  q = answer(q, T + 31_000);
  expect(q.waiting.map((p) => p.startT)).toEqual([40]);
  expect(answer(q, T + 32_000).waiting).toEqual([]);
});

test('keeps the latest few when nobody answers', () => {
  const q = [1, 2, 3, 4, 5, 6].reduce((acc, n) => ask(acc, point(n * 30), T + n * 30_000), EMPTY_QUEUE);
  expect(q.waiting.map((p) => p.startT)).toEqual([90, 120, 150, 180]);
});

test('a let drops the rally just played, never an older unanswered point', () => {
  const older = ask(EMPTY_QUEUE, point(10), T);
  expect(dropReplayed(older, 40, T + 30_000)).toBe(older);
  const both = ask(older, point(40), T + 30_000);
  expect(dropReplayed(both, 50, T + 32_000).waiting.map((p) => p.startT)).toEqual([10]);
  expect(dropReplayed(older, 20, T + 5000).waiting).toEqual([]);
  expect(dropReplayed(EMPTY_QUEUE, 20, T)).toBe(EMPTY_QUEUE);
});

test('one tap answers one question', () => {
  const q = answer(ask(EMPTY_QUEUE, point(10), T), T + 2000);
  expect(isDoubleTap(q, T + 2200)).toBe(true);
  expect(isDoubleTap(q, T + 2500)).toBe(false);
  expect(isDoubleTap(EMPTY_QUEUE, T)).toBe(false);
});

test('reminds once, and again only for the next question', () => {
  let q = ask(EMPTY_QUEUE, point(10), T);
  expect(needsReminder(q, T + 5000)).toBe(false);
  expect(needsReminder(q, T + 12_000)).toBe(true);
  q = remind(q);
  expect(needsReminder(q, T + 60_000)).toBe(false);
  q = answer(ask(q, point(40), T + 60_000), T + 61_000);
  expect(needsReminder(q, T + 62_000)).toBe(false);
  expect(needsReminder(q, T + 74_000)).toBe(true);
  expect(needsReminder(EMPTY_QUEUE, T)).toBe(false);
});

describe('the score each answer leads to', () => {
  const state = (wins: string, format: MatchFormat = DEFAULT_FORMAT) =>
    replay(format, 'me', [...wins].map((w, i) => ({ id: String(i), winner: (w === 'm' ? 'me' : 'opp') as Side }) as never)).state;
  const both = (wins: string, format = DEFAULT_FORMAT) => (['me', 'opp'] as const).map((s) => scoreAfter(state(wins, format), format, s));

  test('points', () => expect(both('m')).toEqual(['30–0', '15–15']));
  test('game and deuce', () => expect(both('mmmoo')).toEqual(['Game', 'Deuce']));
  test('advantage', () => expect(both('mmmooo')).toEqual(['Ad–40', '40–Ad']));
  test('set and match', () => {
    const love6 = 'mmmm'.repeat(5) + 'mmm';
    expect(both(love6)[0]).toBe('Set');
    expect(both(love6 + 'm' + love6)[0]).toBe('Match');
  });
});

test('voice can say it was not a point', () => {
  expect(parseMatchCommand('not a point')).toEqual({ type: 'notAPoint' });
  expect(parseMatchCommand("that's not a point")).toEqual({ type: 'notAPoint' });
  expect(parseMatchCommand('my point')).toMatchObject({ type: 'point', winner: 'me' });
  expect(parseMatchCommand('their point')).toMatchObject({ type: 'point', winner: 'opp' });
});
