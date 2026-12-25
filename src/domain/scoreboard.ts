/**
 * Decode a broadcast scoreboard into the match, point by point.
 *
 * Seam Vision reads the on-screen score box about once a second (vision/seam_vision/scoreboard.py)
 * and hands over noisy readings: digits get dropped, a passing player adds a stray glyph, the box
 * vanishes during replays. Instead of trusting any single reading, this finds the sequence of
 * point winners whose scores best explain *all* of the readings, under the rules of tennis
 * (a hidden-Markov / Viterbi decode over real score states):
 *
 *   - states are actual scores (sets, games, points, tiebreaks), stepped by the app's own scoring
 *     engine, so the result is always a legal match in the chosen format;
 *   - between two readings the score may stay, or move on by a point (or a few, if the box was
 *     hidden for a while);
 *   - each reading is scored against what the box would show for a state, forgiving dropped
 *     tokens far more than invented ones.
 *
 * The decoder works in scoreboard rows (0 = top, 1 = bottom). Which row is "me" is decided by the
 * caller from who served first; the serve icon on the box decides which row served first.
 */
import { applyPoint, currentServer, gameDisplay, initialState, ScoreState } from './scoring';
import { MatchFormat, Side } from './types';

/** [seconds, top-row tokens, bottom-row tokens, serving row (0 top, 1 bottom) or null]. */
export type ScoreboardSample = [number, string[], string[], 0 | 1 | null];

export interface ScoreboardReading {
  names: [string, string];
  samples: ScoreboardSample[];
}

export type Row = 0 | 1;

export interface DecodedPoint {
  winnerRow: Row;
  /** Last time the score before this point was on screen. */
  lastBefore: number;
  /** First time the score after this point was on screen (the point ended before this). */
  seenAt: number;
  /** The new score was read cleanly (every token right) at least once. */
  confirmed: boolean;
  /** Never shown on the box: the match point at the very end, worked out from the box going away. */
  inferred?: boolean;
}

export interface DecodeOptions {
  /** Row to assume served first when the box never shows a serve icon. */
  preferRow?: Row;
  /** Length of the video, used to tell that the match ended after the last reading. */
  videoEnd?: number;
}

/** If the box is gone for this long at the end of the video while someone holds match point, they won it. */
const MATCH_OVER_AFTER_SEC = 20;

export interface ScoreboardDecode {
  points: DecodedPoint[];
  /** Row of the player who served first. */
  firstServerRow: Row;
  /** Readings used, and how many of them matched the decoded score exactly. */
  readings: number;
  exactReadings: number;
  /** The decoded match reached match point and was won. */
  complete: boolean;
}

// Rows map onto the scoring engine's sides: top row = 'me', bottom row = 'opp' (internal only).
const SIDE: Record<Row, Side> = { 0: 'me', 1: 'opp' };
const ROW: Record<Side, Row> = { me: 0, opp: 1 };

/** What the score box shows for a state: each row's set games, then the current game's points. */
export function displayRows(state: ScoreState, format: MatchFormat): [string[], string[]] {
  const done = state.sets.filter((s) => s.winner);
  const cur = state.winner ? undefined : state.sets[state.sets.length - 1];
  const g = state.game;
  const showPoints = !state.winner && g.me + g.opp > 0;
  const d = gameDisplay(state, format);
  const shown = (v: string): string | null => (v === 'Ad' ? 'AD' : v);
  const row = (side: Side): string[] => {
    const out = done.map((s) => String(s[side]));
    if (cur) out.push(String(cur.isMatchTiebreak ? (cur.tiebreak?.[side] ?? 0) : cur[side]));
    if (showPoints && !cur?.isMatchTiebreak) {
      const other: Side = side === 'me' ? 'opp' : 'me';
      // At advantage the box shows "AD" for the leader and leaves the other player's cell empty.
      const mine = shown(d[side]);
      if (!(d[other] === 'Ad' && mine === '40') && mine !== null) out.push(mine);
    }
    return out;
  };
  return [row('me'), row('opp')];
}

/** The "0 games, then points" way of showing a match tiebreak. */
function matchTiebreakAlt(state: ScoreState): [string[], string[]] {
  const done = state.sets.filter((x) => x.winner);
  const tb = state.sets[state.sets.length - 1].tiebreak ?? { me: 0, opp: 0 };
  const row = (side: Side): string[] => [...done.map((x) => String(x[side])), '0', String(tb[side])];
  return [row('me'), row('opp')];
}

// ── reading ↔ state cost ─────────────────────────────────────────────────────

const MISS = 1; // a token on the box the reading missed (most common error)
const MISS_ZERO = 0.6; // zeros are dropped even more often
const EXTRA = 1.6; // a token in the reading that is not on the box
const WRONG = 2.4; // a token read as a different value
const NEAR = 1.0; // same length, one character off, or contains an unreadable glyph

function tokenCost(obs: string, exp: string): number {
  if (obs === exp) return 0;
  if (obs.length === exp.length) {
    let diff = 0;
    for (let i = 0; i < obs.length; i++) if (obs[i] !== exp[i] && obs[i] !== '?') diff += 1;
    if (diff === 0) return 0.4; // only unreadable glyphs
    if (diff === 1 && obs.length > 1) return NEAR;
  }
  return WRONG;
}

/** Edit-distance style alignment cost between a read row and the row a state would show. */
export function rowCost(obs: readonly string[], exp: readonly string[]): number {
  const n = obs.length;
  const m = exp.length;
  let prev = new Array<number>(m + 1);
  prev[0] = 0;
  for (let j = 1; j <= m; j++) prev[j] = prev[j - 1] + (exp[j - 1] === '0' ? MISS_ZERO : MISS);
  for (let i = 1; i <= n; i++) {
    const cur = new Array<number>(m + 1);
    cur[0] = prev[0] + EXTRA;
    for (let j = 1; j <= m; j++) {
      cur[j] = Math.min(
        prev[j - 1] + tokenCost(obs[i - 1], exp[j - 1]),
        prev[j] + EXTRA,
        cur[j - 1] + (exp[j - 1] === '0' ? MISS_ZERO : MISS),
      );
    }
    prev = cur;
  }
  return prev[m];
}

const SERVE_ICON_MISMATCH = 0.8;

// ── decode ───────────────────────────────────────────────────────────────────

/** Cost of a point being played between two readings (keeps the decoder from inventing points). */
const POINT_COST = 3;
const BEAM = 250;
/** States this far behind the best can never catch up in practice; dropping them keeps decoding fast. */
const PRUNE_ABOVE_BEST = 80;
/** The box can hide for a while (replays, changeovers); allow one extra point per this many seconds. */
const SEC_PER_HIDDEN_POINT = 25;
const MAX_POINTS_PER_STEP = 4;
/** How far ahead a clean reading may pull the decoder in one go, and how clean it must be. */
const MAX_CATCH_UP = 7;
const CATCH_UP_EXACT = 0.5;

const keyOf = (s: ScoreState): string =>
  `${s.sets.map((x) => `${x.me}.${x.opp}.${x.winner ?? ''}.${x.tiebreak ? `${x.tiebreak.me}.${x.tiebreak.opp}` : ''}`).join('|')}/${s.game.me}.${s.game.opp}/${s.inTiebreak ? 1 : 0}/${s.winner ?? ''}`;

interface Node {
  state: ScoreState;
  cost: number;
  /** Index into the previous step's node list, and the rows that won the points in between. */
  from: number;
  won: Row[];
}

interface Step {
  t: number;
  top: string[];
  bot: string[];
  serving: Row | null;
  weight: number;
}

/** Merge identical consecutive readings (one step, more weight) and drop empty ones. */
function steps(samples: readonly ScoreboardSample[]): Step[] {
  const out: Step[] = [];
  samples.forEach(([t, top, bot, serving]) => {
    if (top.length + bot.length === 0) return;
    const last = out[out.length - 1];
    if (last && last.serving === serving && last.top.join(',') === top.join(',') && last.bot.join(',') === bot.join(',')) {
      last.weight += 1;
      return;
    }
    out.push({ t, top, bot, serving, weight: 1 });
  });
  return out;
}

/** Per-decode memo: states are revisited thousands of times, so their keys, display rows and
 * successors are worked out once. */
interface Memo {
  format: MatchFormat;
  key: WeakMap<ScoreState, string>;
  shown: Map<string, { top: string[]; bot: string[]; serverRow: Row; over: boolean; fresh: boolean; mtb: [string[], string[]] | null }>;
  next: Map<string, { state: ScoreState; won: Row[] }[]>;
  rows: Map<string, number>;
}

const newMemo = (format: MatchFormat): Memo => ({ format, key: new WeakMap(), shown: new Map(), next: new Map(), rows: new Map() });

function memoKey(m: Memo, s: ScoreState): string {
  let k = m.key.get(s);
  if (k === undefined) {
    k = keyOf(s);
    m.key.set(s, k);
  }
  return k;
}

function memoRowCost(m: Memo, obs: string[], exp: string[]): number {
  const k = `${obs.join(',')}|${exp.join(',')}`;
  let c = m.rows.get(k);
  if (c === undefined) {
    c = rowCost(obs, exp);
    m.rows.set(k, c);
  }
  return c;
}

/** Raw cost of one reading against one state (before weighting). */
function readingCost(m: Memo, state: ScoreState, step: Step): number {
  const key = memoKey(m, state);
  let shown = m.shown.get(key);
  if (!shown) {
    const [top, bot] = displayRows(state, m.format);
    // Some scoreboards (apps such as SwingVision) show "0 0" for points at the start of a game
    // where TV graphics show nothing: both styles are fine.
    const fresh = !state.winner && !state.inTiebreak && state.game.me + state.game.opp === 0;
    // A match tiebreak is shown either as the set's score (TV) or as a "0" games column followed
    // by the tiebreak points (apps such as SwingVision).
    const cur = state.sets[state.sets.length - 1];
    const mtb = !state.winner && cur?.isMatchTiebreak ? matchTiebreakAlt(state) : null;
    shown = { top, bot, serverRow: ROW[currentServer(state)], over: Boolean(state.winner), fresh, mtb };
    m.shown.set(key, shown);
  }
  let c = memoRowCost(m, step.top, shown.top) + memoRowCost(m, step.bot, shown.bot);
  if (shown.fresh) c = Math.min(c, memoRowCost(m, step.top, [...shown.top, '0']) + memoRowCost(m, step.bot, [...shown.bot, '0']));
  if (shown.mtb) c = Math.min(c, memoRowCost(m, step.top, shown.mtb[0]) + memoRowCost(m, step.bot, shown.mtb[1]));
  if (step.serving !== null && !shown.over && shown.serverRow !== step.serving) c += SERVE_ICON_MISMATCH;
  return c;
}

/**
 * A reading that no reachable score explains well is something else on screen (a stats
 * graphic with the players' names, a sponsor panel over the box): it is ignored rather than
 * allowed to pull the score around.
 */
const OUTLIER_COST = 2.5;
const MAX_WEIGHT = 8;
const PLAUSIBLE_WITHIN = 12;

function successors(m: Memo, state: ScoreState, maxPoints: number): { state: ScoreState; won: Row[] }[] {
  const memo = `${memoKey(m, state)}#${maxPoints}`;
  const cached = m.next.get(memo);
  if (cached) return cached;
  const out = [{ state, won: [] as Row[] }];
  let frontier = out;
  for (let k = 0; k < maxPoints; k++) {
    const next: { state: ScoreState; won: Row[] }[] = [];
    frontier.forEach((f) => {
      if (f.state.winner) return;
      ([0, 1] as Row[]).forEach((r) => next.push({ state: applyPoint(f.state, m.format, SIDE[r]), won: [...f.won, r] }));
    });
    out.push(...next);
    frontier = next;
  }
  m.next.set(memo, out);
  return out;
}

function decodeWith(stepsIn: Step[], format: MatchFormat, firstServerRow: Row): { cost: number; won: { row: Row; step: number }[]; final: ScoreState; exact: number } {
  let beam: Node[] = [{ state: initialState(format, SIDE[firstServerRow]), cost: 0, from: -1, won: [] }];
  const history: Node[][] = [];
  const m = newMemo(format);
  let lastUsefulT = stepsIn[0]?.t ?? 0;
  stepsIn.forEach((step, i) => {
    const dt = step.t - lastUsefulT;
    const maxPts = Math.min(MAX_POINTS_PER_STEP, 1 + Math.floor(dt / SEC_PER_HIDDEN_POINT));
    const best = new Map<string, Node>();
    let candidates = beam.map((node) => successors(m, node.state, i === 0 ? MAX_POINTS_PER_STEP : maxPts));
    // Judge outliers against the scores that are actually plausible right now, not against
    // every long shot still in the beam (one of those can match anything).
    let minRaw = Infinity;
    const plausible = (beam[0]?.cost ?? 0) + PLAUSIBLE_WITHIN;
    candidates.forEach((cs, ni) => {
      if (beam[ni].cost <= plausible) cs.forEach(({ state }) => (minRaw = Math.min(minRaw, readingCost(m, state, step))));
    });
    // Fallen behind? If a clean reading is a few points ahead of every plausible score (points
    // were missed while the box was garbled), catch up rather than ignore the board for good.
    if (minRaw > OUTLIER_COST && maxPts < MAX_CATCH_UP) {
      const wider = beam.map((node) => (node.cost <= plausible ? successors(m, node.state, MAX_CATCH_UP) : [{ state: node.state, won: [] as Row[] }]));
      let widerMin = Infinity;
      wider.forEach((cs) => cs.forEach(({ state }) => (widerMin = Math.min(widerMin, readingCost(m, state, step)))));
      if (widerMin <= CATCH_UP_EXACT) {
        candidates = wider;
        minRaw = widerMin;
      }
    }
    const outlier = minRaw > OUTLIER_COST;
    const weight = Math.min(step.weight, MAX_WEIGHT);
    if (!outlier) lastUsefulT = step.t + step.weight - 1;
    beam.forEach((node, ni) => {
      // An outlier reading says nothing about the score: only "nothing happened" is allowed.
      (outlier ? [{ state: node.state, won: [] as Row[] }] : candidates[ni]).forEach(({ state, won }) => {
        const emit = outlier ? 0 : readingCost(m, state, step) * weight;
        const cost = node.cost + won.length * POINT_COST + emit;
        const key = memoKey(m, state);
        const have = best.get(key);
        if (!have || cost < have.cost) best.set(key, { state, cost, from: ni, won });
      });
    });
    history.push(beam);
    const sorted = [...best.values()].sort((a, b) => a.cost - b.cost);
    const cutoff = (sorted[0]?.cost ?? 0) + PRUNE_ABOVE_BEST;
    beam = sorted.filter((n) => n.cost <= cutoff).slice(0, BEAM);
  });
  history.push(beam);
  // Backtrack from the best final node.
  let idx = 0;
  const won: { row: Row; step: number }[] = [];
  let exact = 0;
  for (let s = history.length - 1; s >= 1; s--) {
    const node = history[s][idx];
    const step = stepsIn[s - 1];
    const [top, bot] = displayRows(node.state, format);
    if (step.top.join(',') === top.join(',') && step.bot.join(',') === bot.join(',')) exact += step.weight;
    node.won
      .slice()
      .reverse()
      .forEach((row) => won.push({ row, step: s - 1 }));
    idx = node.from;
  }
  won.reverse();
  return { cost: beam[0]?.cost ?? Infinity, won, final: beam[0]?.state ?? initialState(format, 'me'), exact };
}

/**
 * Decode the readings. Both possible first servers are tried and the one the serve icon (and the
 * readings) agree with wins; `preferRow` breaks a tie when the box never showed the icon.
 */
export function decodeScoreboard(reading: Pick<ScoreboardReading, 'samples'>, format: MatchFormat, options: DecodeOptions = {}): ScoreboardDecode | null {
  const preferRow = options.preferRow ?? 0;
  const st = steps(reading.samples);
  if (st.reduce((n, x) => n + x.weight, 0) < 5) return null;
  const a = decodeWith(st, format, preferRow);
  const b = decodeWith(st, format, preferRow === 0 ? 1 : 0);
  const pick = b.cost < a.cost - 1e-6 ? { ...b, row: (preferRow === 0 ? 1 : 0) as Row } : { ...a, row: preferRow };
  if (pick.won.length === 0) return null;
  // Exact-reading confirmation per point: the score after point k shown exactly at some step
  // before point k+1 happened.
  const replayed: ScoreState[] = [];
  let s = initialState(format, SIDE[pick.row]);
  pick.won.forEach((w) => {
    s = applyPoint(s, format, SIDE[w.row]);
    replayed.push(s);
  });
  const points: DecodedPoint[] = pick.won.map((w, k) => {
    const nextStep = k + 1 < pick.won.length ? pick.won[k + 1].step : st.length;
    const [top, bot] = displayRows(replayed[k], format);
    let confirmed = false;
    for (let j = w.step; j < nextStep && !confirmed; j++) confirmed = st[j].top.join(',') === top.join(',') && st[j].bot.join(',') === bot.join(',');
    return {
      winnerRow: w.row,
      lastBefore: w.step > 0 ? st[w.step - 1].t + st[w.step - 1].weight - 1 : st[0].t,
      seenAt: st[w.step].t,
      confirmed,
    };
  });
  // Broadcasts usually drop the score box the moment the match ends, so the final point is never
  // shown. If exactly one player held match point and the video runs on without the box, the
  // match ended there: that player won the last point.
  let final = s;
  const lastStep = st[st.length - 1];
  const lastT = lastStep.t + lastStep.weight - 1;
  if (!final.winner && options.videoEnd !== undefined && options.videoEnd - lastT >= MATCH_OVER_AFTER_SEC) {
    const closers = ([0, 1] as Row[]).filter((r) => applyPoint(final, format, SIDE[r]).winner);
    if (closers.length === 1) {
      final = applyPoint(final, format, SIDE[closers[0]]);
      points.push({ winnerRow: closers[0], lastBefore: lastT, seenAt: lastT + 1, confirmed: false, inferred: true });
    }
  }
  return {
    points,
    firstServerRow: pick.row,
    readings: st.reduce((n, x) => n + x.weight, 0),
    exactReadings: pick.exact,
    complete: Boolean(final.winner),
  };
}

/** The player ('me' / 'opp') on each scoreboard row, given who the user said served first. */
export function rowSides(decode: Pick<ScoreboardDecode, 'firstServerRow'>, firstServer: Side): Record<Row, Side> {
  const other: Side = firstServer === 'me' ? 'opp' : 'me';
  return decode.firstServerRow === 0 ? { 0: firstServer, 1: other } : { 0: other, 1: firstServer };
}
