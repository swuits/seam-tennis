import { assignServes, commentaryCalls, dropReplays, judgeServes, scoreBroadcast, secondServeBelow, serveTime, SpeedEvent, strikesAfter } from '../broadcast';
import { displayRows, ScoreboardSample } from '../scoreboard';
import { applyPoint, initialState } from '../scoring';
import { DEFAULT_FORMAT, Side } from '../types';

const ev = (t: number, speed: number, since = t - 0.5): SpeedEvent => ({ t, speed, since });

describe('serveTime', () => {
  it('puts a serve watched live just before its reading', () => {
    expect(serveTime(ev(100, 110, 99.5))).toBe(99);
  });
  it('puts a serve seen only after a cut at the start of the gap', () => {
    expect(serveTime(ev(170, 88, 140))).toBe(140.5);
  });
});

describe('assignServes', () => {
  it('gives a double fault its second serve even when it was shown after the score changed', () => {
    // Point 0 ends (score shown) at 150. Its second serve was struck at ~145 during replays and
    // the board was only seen again at 167. Point 1's serve is watched live at 180.
    const points = [{ seenAt: 150 }, { seenAt: 200 }];
    const out = assignServes(points, [ev(138, 106, 137), ev(167, 91, 139), ev(180, 112, 179.5)]);
    expect(out[0].map((e) => e.speed)).toEqual([106, 91]);
    expect(out[1].map((e) => e.speed)).toEqual([112]);
  });
});

describe('dropReplays', () => {
  it('ignores a replay that puts an old speed on the board between two live readings', () => {
    const out = dropReplays([ev(403, 112), ev(426.75, 86, 406), ev(433, 112, 428)]);
    expect(out.map((e) => e.speed)).toEqual([112]);
  });
  it('ignores a speed seen right after a cut that repeats a recent serve', () => {
    const out = dropReplays([ev(3269, 102), ev(3272, 109), ev(3313, 102), ev(3331.75, 109, 3313.5), ev(3335.75, 101)]);
    expect(out.map((e) => e.speed)).toEqual([102, 109, 102, 101]);
  });
  it('keeps two different serves', () => {
    expect(dropReplays([ev(10, 110), ev(25, 86)]).map((e) => e.speed)).toEqual([110, 86]);
  });
});

describe('assignServes with speeds', () => {
  it('puts a fast reading seen after a cut into the next point (its first serve)', () => {
    const points = [{ seenAt: 150 }, { seenAt: 200 }];
    const slow = (e: SpeedEvent) => e.speed < 98;
    const out = assignServes(points, [ev(138, 106, 137), ev(171, 111, 141)], slow);
    expect(out[0].map((e) => e.speed)).toEqual([106]);
    expect(out[1].map((e) => e.speed)).toEqual([111]);
  });
  it('counts near-identical speeds in one point once', () => {
    const out = assignServes([{ seenAt: 100 }], [ev(20, 104), ev(60, 105, 30)], () => true);
    expect(out[0]).toHaveLength(1);
  });
});

describe('commentaryCalls', () => {
  it('finds aces and double faults, not words that contain "ace"', () => {
    const calls = commentaryCalls([
      { t: 10, text: 'Another ace for Sabalenka!' },
      { t: 20, text: 'She needs to find her place on court.' },
      { t: 30, text: "That's a double fault." },
      { t: 40, text: 'Double-fault number four.' },
    ]);
    expect(calls).toEqual([
      { t: 10, call: 'ace' },
      { t: 30, call: 'doubleFault' },
      { t: 40, call: 'doubleFault' },
    ]);
  });
});

describe('secondServeBelow', () => {
  it('splits first and second serves', () => {
    const t = secondServeBelow([112, 110, 115, 108, 113, 85, 88, 82, 90, 111]);
    expect(t).not.toBeNull();
    expect(t!).toBeGreaterThan(90);
    expect(t!).toBeLessThan(108);
  });
  it('gives up with too few serves or no clear second group', () => {
    expect(secondServeBelow([110, 112])).toBeNull();
    expect(secondServeBelow([100, 101, 102, 103, 104, 102, 101, 103])).toBeNull();
  });
});

describe('judgeServes', () => {
  it('reads one fast serve as a first serve in', () => {
    expect(judgeServes({ speeds: [ev(10, 112)], hits: [], secondBelow: 98 }).serve).toBe('first');
  });
  it('reads one slow serve as a second serve (the fault was missed)', () => {
    expect(judgeServes({ speeds: [ev(10, 84)], hits: [], secondBelow: 98 }).serve).toBe('second');
  });
  it('reads two serves as a second serve', () => {
    expect(judgeServes({ speeds: [ev(10, 112), ev(25, 85)], hits: [], secondBelow: 98 }).serve).toBe('second');
  });
  it('leaves the serve unknown, with low confidence, when the board was never read', () => {
    const v = judgeServes({ speeds: [], hits: [], secondBelow: 98 });
    expect(v.serve).toBeUndefined();
    expect(v.confidence).toBeLessThan(0.5);
    expect(v.inPlayT).toBeUndefined();
  });
});

describe('strikesAfter', () => {
  it('ignores the serve itself and counts the replies', () => {
    expect(strikesAfter([9.9, 10.1, 11.2, 12.4], 10, 12.5)).toBe(2);
  });
});

describe('scoreBroadcast', () => {
  /** Readings of a short match, one per second, plus speed readings and racket strikes. */
  function broadcast(points: Side[]) {
    const samples: ScoreboardSample[] = [];
    const events: [number, number, number][] = [];
    const hits: number[] = [];
    let s = initialState(DEFAULT_FORMAT, 'me');
    let t = 0;
    points.forEach((w, i) => {
      const [top, bot] = displayRows(s, DEFAULT_FORMAT);
      for (let k = 0; k < 20; k++) samples.push([t + k, top, bot, null]);
      // Every third point needs a second serve; the rest go in first time. Rallies have replies.
      const serveAt = t + 8;
      if (i % 3 === 2) {
        events.push([serveAt + 1, 110, serveAt + 0.5], [serveAt + 9, 84, serveAt + 8.5]);
        hits.push(serveAt, serveAt + 8, serveAt + 9, serveAt + 10);
      } else {
        events.push([serveAt + 1, 110 + (i % 4), serveAt + 0.5]);
        hits.push(serveAt, serveAt + 1, serveAt + 2);
      }
      s = applyPoint(s, DEFAULT_FORMAT, w);
      t += 20;
    });
    return { samples, events, hits, end: t + 90 };
  }

  it('scores every point from the scoreboard and serve readings', () => {
    const truth: Side[] = ['me', 'opp', 'me', 'me', 'opp', 'me', 'opp', 'me', 'me', 'opp', 'opp', 'me'];
    const b = broadcast(truth);
    const r = scoreBroadcast(
      { format: DEFAULT_FORMAT, firstServer: 'me' },
      { scoreboard: { names: ['A', 'B'], box: [], samples: b.samples }, speedboard: { unit: 'mph', box: [], events: b.events }, hits: b.hits, duration: b.end },
      (i) => `p${i}`,
    )!;
    expect(r).not.toBeNull();
    // The last point is never shown on the box; it is not match point here, so it stays unknown.
    expect(r.points.map((p) => p.winner)).toEqual(truth.slice(0, -1));
    expect(r.points.map((p) => p.serve)).toEqual(truth.slice(0, -1).map((_, i) => (i % 3 === 2 ? 'second' : 'first')));
    expect(r.points.every((p) => p.auto.method === 'scoreboard')).toBe(true);
  });

  it('calls an ace only when the commentary says so and the server won', () => {
    const truth: Side[] = ['me', 'opp', 'me', 'me', 'opp', 'me', 'opp', 'me'];
    const b = broadcast(truth);
    const r = scoreBroadcast(
      { format: DEFAULT_FORMAT, firstServer: 'me' },
      {
        scoreboard: { names: ['A', 'B'], box: [], samples: b.samples },
        speedboard: { unit: 'mph', box: [], events: b.events },
        hits: b.hits,
        duration: b.end,
        // Point 0 (won by the server, 'me') and point 1 (lost by the server) both get "ace".
        commentary: [
          { t: 15, text: 'Ace down the T.' },
          { t: 35, text: 'Ace? No, it was returned.' },
        ],
      },
      (i) => `p${i}`,
    )!;
    expect(r.points[0].outcome).toBe('ace');
    expect(r.points[1].outcome).toBeUndefined();
  });

  it('returns null without a scoreboard so ball tracking takes over', () => {
    expect(scoreBroadcast({ format: DEFAULT_FORMAT, firstServer: 'me' }, { scoreboard: null, speedboard: null, hits: [] }, String)).toBeNull();
  });
});
