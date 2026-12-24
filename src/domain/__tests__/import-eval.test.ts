import { alignPoints, gameWinners } from '../evaluation';
import { buildFormat, PRESETS } from '../formatPresets';
import { analysisMinutes, describeImport } from '../importEstimate';
import { DEFAULT_FORMAT, Side } from '../types';

const pts = (s: string) => [...s].map((c) => ({ winner: (c === 'M' ? 'me' : 'opp') as Side }));

describe('alignPoints', () => {
  test('a perfect prediction matches every point', () => {
    const a = alignPoints(pts('MMOM'), pts('MMOM'));
    expect(a).toMatchObject({ matched: 4, winnerRight: 4, missed: 0, extra: 0 });
  });

  test('an extra point (e.g. a replay) and a missed point are counted, not mis-paired', () => {
    const extra = alignPoints(pts('MMOOMM'), pts('MMOOOMM'));
    expect(extra).toMatchObject({ matched: 6, winnerRight: 6, extra: 1, missed: 0 });
    const missed = alignPoints(pts('MMOOMMOO'), pts('MMOMMOO'));
    expect(missed).toMatchObject({ missed: 1, extra: 0, winnerRight: 7 });
  });

  test('wrong winners are counted, and whether Seam had flagged them', () => {
    const predicted = [{ winner: 'opp' as Side, auto: { confidence: 0.4 } }, { winner: 'me' as Side, auto: { confidence: 0.9 } }, { winner: 'opp' as Side, auto: { confidence: 0.9 } }];
    const a = alignPoints(pts('MMM'), predicted);
    expect(a).toMatchObject({ matched: 3, winnerRight: 1, wrongFlagged: 1 });
  });
});

test('gameWinners lists who won each game, set by set', () => {
  // A love game each way, then a set at 6-0 for me.
  const set = 'MMMM'.repeat(6);
  expect(gameWinners(DEFAULT_FORMAT, 'me', pts(set + 'OOOO'))).toEqual(['MMMMMM', 'O']);
});

test('buildFormat keeps a match-tiebreak decider and applies no-ad', () => {
  expect(buildFormat('matchTb', true, 'advantage')).toEqual({ ...PRESETS.matchTb.format, noAd: true, finalSet: 'matchTiebreak' });
  expect(buildFormat('standard', false, 'advantage').finalSet).toBe('advantage');
});

test('import descriptions are short and honest', () => {
  expect(analysisMinutes(30)).toBe(1);
  expect(describeImport(4960, 310 * 1024 ** 2)).toMatch(/^1:22:40 · 310 MB · about \d+ min to analyse on your Mac$/);
  expect(describeImport(null, 3 * 1024 ** 3)).toBe('3.0 GB');
  expect(describeImport(null, null)).toBe('Ready to import');
});

describe('alignByTime', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { alignByTime } = require('../evaluation') as typeof import('../evaluation');
  const truth = pts('MOM');
  const times = [20, 50, 80];

  test('each real point takes the detected point that ended in its interval', () => {
    const predicted = [
      { winner: 'me' as Side, endT: 15 },
      { winner: 'me' as Side, endT: 45 }, // wrong winner
      { winner: 'me' as Side, endT: 75 },
    ];
    expect(alignByTime(times, predicted, truth)).toMatchObject({ found: 3, winnerRight: 2, missed: 0, extra: 0, timed: 3 });
  });

  test('replays inside an interval are extra; an empty interval is a miss; unknown times are skipped', () => {
    const predicted = [
      { winner: 'me' as Side, endT: 10 }, // replay of the previous point
      { winner: 'me' as Side, endT: 18 },
      { winner: 'me' as Side, endT: 78 },
    ];
    expect(alignByTime(times, predicted, truth)).toMatchObject({ found: 2, missed: 1, extra: 1 });
    expect(alignByTime([20, null, 80], predicted, truth)).toMatchObject({ timed: 1 });
  });
});
