import { decodeScoreboard, displayRows, rowCost, rowSides, ScoreboardSample } from '../scoreboard';
import { applyPoint, currentServer, initialState, replay, ScoreState } from '../scoring';
import { DEFAULT_FORMAT, MatchFormat, Point, Side } from '../types';

/** Small deterministic PRNG so the noisy matches are the same on every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const stateAfter = (format: MatchFormat, firstServer: Side, winners: Side[]): ScoreState =>
  winners.reduce((s, w) => applyPoint(s, format, w), initialState(format, firstServer));

describe('displayRows: what the score box shows', () => {
  it('shows only games at the start of a game', () => {
    expect(displayRows(initialState(DEFAULT_FORMAT, 'me'), DEFAULT_FORMAT)).toEqual([['0'], ['0']]);
  });

  it('shows points once the game is under way, including 0', () => {
    const s = stateAfter(DEFAULT_FORMAT, 'me', ['me']);
    expect(displayRows(s, DEFAULT_FORMAT)).toEqual([['0', '15'], ['0', '0']]);
  });

  it('shows AD for the leader and leaves the other cell empty', () => {
    const s = stateAfter(DEFAULT_FORMAT, 'me', ['me', 'me', 'me', 'opp', 'opp', 'opp', 'opp']);
    expect(displayRows(s, DEFAULT_FORMAT)).toEqual([['0'], ['0', 'AD']]);
  });

  it('keeps finished sets on the left and shows tiebreak points as numbers', () => {
    const sixThree: Side[] = [];
    for (let g = 0; g < 9; g++) for (let p = 0; p < 4; p++) sixThree.push(g < 6 ? 'me' : 'opp');
    // 6-3 to me (games won in a row: me×6 then opp×3 would end at 6-0; interleave instead).
    const games: Side[] = ['me', 'opp', 'me', 'opp', 'me', 'opp', 'me', 'me', 'me'];
    const set1 = games.flatMap((g) => [g, g, g, g]);
    const to66: Side[] = [];
    for (let g = 0; g < 12; g++) to66.push(...Array<Side>(4).fill(g % 2 === 0 ? 'me' : 'opp'));
    const s = stateAfter(DEFAULT_FORMAT, 'me', [...set1, ...to66, 'me', 'me', 'opp']);
    expect(s.inTiebreak).toBe(true);
    expect(displayRows(s, DEFAULT_FORMAT)).toEqual([
      ['6', '6', '2'],
      ['3', '6', '1'],
    ]);
  });

  it('shows the final set scores and nothing else once the match is over', () => {
    const straight = Array<Side>(48).fill('me');
    const s = stateAfter(DEFAULT_FORMAT, 'me', straight);
    expect(s.winner).toBe('me');
    expect(displayRows(s, DEFAULT_FORMAT)).toEqual([
      ['6', '6'],
      ['0', '0'],
    ]);
  });
});

describe('rowCost', () => {
  it('is zero for an exact reading', () => {
    expect(rowCost(['6', '3', '15'], ['6', '3', '15'])).toBe(0);
  });
  it('forgives dropped tokens (zeros most of all) more than invented ones', () => {
    const dropped = rowCost(['6', '15'], ['6', '3', '15']);
    const droppedZero = rowCost(['6', '15'], ['6', '0', '15']);
    const extra = rowCost(['6', '3', '15', '4'], ['6', '3', '15']);
    expect(droppedZero).toBeLessThan(dropped);
    expect(dropped).toBeLessThan(extra);
  });
  it('treats unreadable glyphs as nearly right', () => {
    expect(rowCost(['1?'], ['15'])).toBeLessThan(rowCost(['30'], ['15']));
  });
});

/** Simulate a broadcast's readings of a match: a reading a second, with realistic errors. */
function simulate(
  points: Side[],
  format: MatchFormat,
  firstServer: Side,
  seed: number,
  opts: { drop?: number; extra?: number; wrong?: number; hidden?: number; graphics?: number; topIs?: Side } = {},
): { samples: ScoreboardSample[]; videoEnd: number } {
  const r = rng(seed);
  const { drop = 0.15, extra = 0.04, wrong = 0.02, hidden = 0.25, graphics = 0.01, topIs = 'me' } = opts;
  const samples: ScoreboardSample[] = [];
  let t = 0;
  let state = initialState(format, firstServer);
  const swap = topIs === 'opp';
  const emit = (dur: number, s: ScoreState) => {
    const [me, opp] = displayRows(s, format);
    const rows = swap ? [opp, me] : [me, opp];
    const server = currentServer(s);
    const servingRow = ((server === 'me') !== swap ? 0 : 1) as 0 | 1;
    const hide = r() < hidden;
    for (let k = 0; k < dur; k++, t++) {
      if (hide && k < dur * 0.6) continue; // a replay or close-up: no box
      if (r() < graphics) {
        samples.push([t, [String(Math.floor(r() * 9) + 1)], [String(Math.floor(r() * 9) + 1)], null]); // a stats graphic
        continue;
      }
      const noisy = rows.map((row) => {
        const out: string[] = [];
        row.forEach((tok) => {
          const u = r();
          if (u < drop) return;
          if (u < drop + wrong) out.push(String(Math.floor(r() * 10)));
          else out.push(tok);
          if (r() < extra) out.push(r() < 0.5 ? '1' : 'A');
        });
        return out;
      });
      samples.push([t, noisy[0], noisy[1], r() < 0.6 ? servingRow : null]);
    }
  };
  points.forEach((w) => {
    emit(15 + Math.floor(r() * 25), state);
    state = applyPoint(state, format, w);
  });
  // The box disappears the moment the match ends; the ceremony runs on.
  return { samples, videoEnd: t + 90 };
}

function randomMatch(format: MatchFormat, firstServer: Side, seed: number, bias = 0.5): Side[] {
  const r = rng(seed);
  const out: Side[] = [];
  let s = initialState(format, firstServer);
  while (!s.winner) {
    // Server wins ~62% of points, like the pros; `bias` tilts the match.
    const server = currentServer(s);
    const pServer = 0.62 + (server === 'me' ? bias - 0.5 : 0.5 - bias) * 0.3;
    const w: Side = r() < pServer ? server : server === 'me' ? 'opp' : 'me';
    out.push(w);
    s = applyPoint(s, format, w);
  }
  return out;
}

describe('decodeScoreboard', () => {
  const toRows = (points: Side[], topIs: Side = 'me') => points.map((w) => (w === topIs ? 0 : 1));

  it.each([1, 2, 3, 4, 5, 6])('recovers every point of a noisy best-of-3 broadcast (seed %i)', (seed) => {
    const truth = randomMatch(DEFAULT_FORMAT, 'me', seed * 7);
    const { samples, videoEnd } = simulate(truth, DEFAULT_FORMAT, 'me', seed);
    const d = decodeScoreboard({ samples }, DEFAULT_FORMAT, { videoEnd });
    expect(d).not.toBeNull();
    expect(d!.points.map((p) => p.winnerRow)).toEqual(toRows(truth));
    expect(d!.complete).toBe(true);
  });

  it('works for best of 5 with a 10-point final-set tiebreak and no-ad', () => {
    const format: MatchFormat = { ...DEFAULT_FORMAT, bestOf: 5, noAd: true };
    const truth = randomMatch(format, 'opp', 99, 0.5);
    const { samples, videoEnd } = simulate(truth, format, 'opp', 3);
    const d = decodeScoreboard({ samples }, format, { videoEnd });
    expect(d!.points.map((p) => p.winnerRow)).toEqual(toRows(truth));
  });

  it('finds which row served first from the serve icon, whichever row the user is on', () => {
    const truth = randomMatch(DEFAULT_FORMAT, 'opp', 11);
    // The first server ('opp') is on the top row here.
    const { samples, videoEnd } = simulate(truth, DEFAULT_FORMAT, 'opp', 5, { topIs: 'opp' });
    const d = decodeScoreboard({ samples }, DEFAULT_FORMAT, { videoEnd, preferRow: 1 })!;
    expect(d.firstServerRow).toBe(0);
    const sides = rowSides(d, 'opp');
    expect(sides).toEqual({ 0: 'opp', 1: 'me' });
    const decoded: Point[] = d.points.map((p, i) => ({ id: String(i), winner: sides[p.winnerRow] }));
    const truthPoints: Point[] = truth.map((w, i) => ({ id: String(i), winner: w }));
    expect(replay(DEFAULT_FORMAT, 'opp', decoded).state.winner).toBe(replay(DEFAULT_FORMAT, 'opp', truthPoints).state.winner);
    expect(decoded.map((p) => p.winner)).toEqual(truth);
  });

  it('infers the unseen final point only when the video runs on without the box', () => {
    const truth = randomMatch(DEFAULT_FORMAT, 'me', 21);
    const { samples } = simulate(truth, DEFAULT_FORMAT, 'me', 8);
    const lastT = samples[samples.length - 1][0];
    const cut = decodeScoreboard({ samples }, DEFAULT_FORMAT, { videoEnd: lastT + 2 })!;
    expect(cut.complete).toBe(false);
    expect(cut.points).toHaveLength(truth.length - 1);
    const full = decodeScoreboard({ samples }, DEFAULT_FORMAT, { videoEnd: lastT + 60 })!;
    expect(full.complete).toBe(true);
    expect(full.points.at(-1)).toMatchObject({ inferred: true, confirmed: false, winnerRow: truth.at(-1) === 'me' ? 0 : 1 });
  });

  it('ignores a graphic that covers the box for a while', () => {
    const truth: Side[] = ['me', 'me', 'opp', 'opp', 'opp', 'me'];
    const { samples } = simulate(truth, DEFAULT_FORMAT, 'me', 2, { drop: 0, extra: 0, wrong: 0, hidden: 0, graphics: 0 });
    // A seeded-player graphic ("1" / "3") sits in the box for 8 s mid-game.
    const mid = samples[40][0];
    const covered: ScoreboardSample[] = samples.map((s) => (s[0] >= mid && s[0] < mid + 8 ? [s[0], ['1'], ['3'], null] : s));
    const d = decodeScoreboard({ samples: covered }, DEFAULT_FORMAT)!;
    expect(d.points.map((p) => p.winnerRow).slice(0, 5)).toEqual(toRows(truth).slice(0, 5));
  });

  it('times each point between the last reading of the old score and the first of the new', () => {
    const truth: Side[] = ['me', 'opp'];
    const samples: ScoreboardSample[] = [
      [0, ['0'], ['0'], 0],
      [1, ['0'], ['0'], 0],
      [2, ['0'], ['0'], 0],
      [3, ['0'], ['0'], 0],
      [10, ['0', '15'], ['0', '0'], 0],
      [11, ['0', '15'], ['0', '0'], 0],
      [12, ['0', '15'], ['0', '0'], 0],
      [30, ['0', '15'], ['0', '15'], 0],
      [31, ['0', '15'], ['0', '15'], 0],
      [32, ['0', '15'], ['0', '15'], 0],
    ];
    const d = decodeScoreboard({ samples }, DEFAULT_FORMAT)!;
    expect(d.points.map((p) => p.winnerRow)).toEqual(toRows(truth));
    expect(d.points[0]).toMatchObject({ lastBefore: 3, seenAt: 10, confirmed: true });
    expect(d.points[1]).toMatchObject({ lastBefore: 12, seenAt: 30, confirmed: true });
  });

  it('returns null when there is nothing to decode', () => {
    expect(decodeScoreboard({ samples: [] }, DEFAULT_FORMAT)).toBeNull();
  });
});
