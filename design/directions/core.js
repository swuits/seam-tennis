/* Shared by all five directions: tennis scoring, win chance, one sample match, and small helpers. */
const NAMES = ['Sam', 'Carlos'];
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------- win chance: a point on serve is won 62% of the time ---------- */
const SERVE = 0.62;
const memo = new Map();
const once = (k, f) => (memo.has(k) ? memo.get(k) : (memo.set(k, f()), memo.get(k)));
const gameP = (a, b, p) => once(`g${a},${b},${p}`, () => {
  if (a >= 3 && b >= 3) { const d = (p * p) / (p * p + (1 - p) ** 2); return a === b ? d : a > b ? (a - b > 1 ? 1 : p + (1 - p) * d) : b - a > 1 ? 0 : p * d; }
  if (a >= 4) return 1; if (b >= 4) return 0;
  return p * gameP(a + 1, b, p) + (1 - p) * gameP(a, b + 1, p);
});
const tieP = (a, b) => once(`t${a},${b}`, () => (a >= 7 && a - b > 1 ? 1 : b >= 7 && b - a > 1 ? 0 : a >= 6 && b >= 6 ? (a === b ? 0.5 : a > b ? 0.75 : 0.25) : (tieP(a + 1, b) + tieP(a, b + 1)) / 2));
const setP = (a, b, srv) => once(`s${a},${b},${srv}`, () => {
  if ((a >= 6 && a - b > 1) || a === 7) return 1; if ((b >= 6 && b - a > 1) || b === 7) return 0;
  if (a === 6 && b === 6) return 0.5;
  const w = srv === 0 ? gameP(0, 0, SERVE) : 1 - gameP(0, 0, SERVE);
  return w * setP(a + 1, b, 1 - srv) + (1 - w) * setP(a, b + 1, 1 - srv);
});
const matchP = (a, b) => (a > 1 ? 1 : b > 1 ? 0 : a === b ? 0.5 : a > b ? 0.75 : 0.25);

/* ---------- scoring, best of three ---------- */
class Game {
  constructor(s) { Object.assign(this, { sets: [], games: [0, 0], pts: [0, 0], server: 0, winner: null }, structuredClone(s)); this.past = []; this.log = []; }
  get tie() { return this.games[0] === 6 && this.games[1] === 6; }
  setsWon(i) { return this.sets.filter((s) => s[i] > s[1 - i]).length; }
  snap() { const { sets, games, pts, server, winner } = this; return structuredClone({ sets, games, pts, server, winner }); }
  point(w) {
    if (this.winner !== null) return null;
    this.past.push(this.snap()); this.log.push(w);
    const wasTie = this.tie, need = wasTie ? 7 : 4, l = 1 - w;
    this.pts[w]++;
    if (this.pts[w] < need || this.pts[w] - this.pts[l] < 2) { if (wasTie && (this.pts[0] + this.pts[1]) % 2) this.server = 1 - this.server; return 'point'; }
    this.pts = [0, 0]; this.games[w]++; this.server = 1 - this.server;
    if (!(wasTie || (this.games[w] >= 6 && this.games[w] - this.games[l] > 1))) return 'game';
    this.sets.push(this.games); this.games = [0, 0];
    if (this.setsWon(w) === 2) { this.winner = w; return 'match'; }
    return 'set';
  }
  undo() { const s = this.past.pop(); if (s) { Object.assign(this, s); this.log.pop(); } return Boolean(s); }
  label(i) {
    const [a, b] = [this.pts[i], this.pts[1 - i]];
    if (this.tie) return String(a);
    if (a >= 3 && b >= 3) return a > b ? 'Ad' : '40';
    return ['0', '15', '30', '40'][a];
  }
  /** The set scores of one player, the current set last. */
  row(i) { return [...this.sets.map((s) => s[i]), ...(this.winner === null ? [this.games[i]] : [])]; }
  status() {
    if (this.winner !== null) return `${NAMES[this.winner]} wins the match`;
    for (const kind of ['match', 'set', 'game']) for (const w of [0, 1]) {
      if (new Game(this.snap()).point(w) !== kind) continue;
      const n = NAMES[w];
      if (kind !== 'game') return `${kind === 'match' ? 'Match' : 'Set'} point, ${n}`;
      return `${w === this.server ? 'Game' : 'Break'} point, ${n}`;
    }
    if (!this.tie && this.pts[0] >= 3 && this.pts[0] === this.pts[1]) return 'Deuce';
    return this.tie ? 'Tiebreak' : `${NAMES[this.server]} to serve`;
  }
  chance() {
    if (this.winner !== null) return this.winner === 0 ? 1 : 0;
    const [a, b] = this.games, mine = this.server === 0;
    const g = this.tie ? tieP(...this.pts) : mine ? gameP(this.pts[0], this.pts[1], SERVE) : 1 - gameP(this.pts[1], this.pts[0], SERVE);
    const s = this.tie ? g : g * setP(a + 1, b, 1 - this.server) + (1 - g) * setP(a, b + 1, 1 - this.server);
    const [x, y] = [this.setsWon(0), this.setsWon(1)];
    return s * matchP(x + 1, y) + (1 - s) * matchP(x, y + 1);
  }
}
const newLive = () => new Game({ sets: [[6, 4]], games: [3, 4], pts: [2, 1], server: 0 });

/* ---------- the sample match: Sam beat Carlos 7-6 2-6 6-2, every point played through the engine ---------- */
const REPORT = (() => {
  let seed = 369; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const g = new Game({}), points = [];
  const play = (w, extra) => {
    const before = g.chance(), server = g.server, set = g.sets.length, score = `${g.label(0)}–${g.label(1)}`, games = [...g.games], status = g.status();
    const event = g.point(w);
    points.push({ w, server, set, score, games, status, event, before, after: g.chance(), rally: 1 + Math.floor(rnd() ** 1.7 * 14), first: rnd() < 0.62, x: rnd(), y: rnd(), ...extra });
  };
  const winGame = (w) => {
    const r = rnd(), lost = r < 0.18 ? 0 : r < 0.42 ? 1 : r < 0.72 ? 2 : 3, seq = [];
    for (let i = 0; i < Math.min(lost, 3); i++) seq.push(1 - w);
    for (let i = 0; i < 3; i++) seq.push(w);
    for (let i = seq.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [seq[i], seq[j]] = [seq[j], seq[i]]; } if (lost === 3) seq.push(w); seq.push(w); seq.forEach((p) => play(p));
  };
  'MOMOMOMOMOMO'.split('').forEach((c) => winGame(c === 'M' ? 0 : 1));
  [0, 1, 0, 0, 0, 1, 0, 0, 0].forEach((w) => play(w));
  'OOMOOMOO'.split('').forEach((c) => winGame(c === 'M' ? 0 : 1));
  'MMOMMOMM'.split('').forEach((c) => winGame(c === 'M' ? 0 : 1));
  const n = points.length, mine = points.filter((p) => p.w === 0).length, pct = (a, b) => Math.round((100 * a) / b);
  const on = (i) => points.filter((p) => p.server === i && p.set >= 0);
  const bp = (i) => points.filter((p) => p.status === `Break point, ${NAMES[i]}` || (/^(Set|Match) point/.test(p.status) && p.status.endsWith(NAMES[i]) && p.server !== i));
  const first = (i) => pct(on(i).filter((p) => p.first).length, on(i).length);
  const held = (i) => pct(on(i).filter((p) => p.w === i).length, on(i).length);
  const conv = (i) => `${bp(i).filter((p) => p.w === i).length}/${bp(i).length}`;
  const turn = points.reduce((best, p, i) => (p.w === 0 && p.after - p.before > points[best].after - points[best].before ? i : best), points.findIndex((p) => p.w === 0));
  return { sets: g.sets, points, n, mine, minutes: 77, longest: Math.max(...points.map((p) => p.rally)), turn,
    stats: [['Points won', mine, n - mine], ['First serves in', first(0), first(1), '%'], ['Points won on serve', held(0), held(1), '%'], ['Break points won', conv(0), conv(1)]] };
})();
const TURN = REPORT.points[REPORT.turn];
const TURN_TEXT = `Set ${TURN.set + 1}, ${TURN.games.join('–')}, ${TURN.score}`;
const share = (v) => (typeof v === 'string' ? (v.split('/')[1] === '0' ? 0 : v.split('/')[0] / v.split('/')[1]) : v);

/* ---------- helpers ---------- */
const spring = (el, frames, o = {}) => (still || !el.animate ? null : el.animate(frames, { duration: 420, easing: 'cubic-bezier(.2,1.2,.3,1)', ...o }));
/** Rolls the old text out and the new one in, up or down. */
function roll(el, text, dir = 1) {
  if (el.dataset.v === String(text)) return;
  const first = el.dataset.v === undefined; el.dataset.v = text; el.textContent = text;
  if (!first) spring(el, [{ transform: `translateY(${28 * dir}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380 });
}
let ballId = 0;
const ball = (cls = '', o = {}) => { const id = `b${++ballId}`; return `<svg class="ball ${cls}" viewBox="0 0 100 100" aria-hidden="true"><clipPath id="${id}"><circle cx="50" cy="50" r="46"/></clipPath><circle cx="50" cy="50" r="46" fill="${o.fill ?? '#E1F53E'}"/><path clip-path="url(#${id})" d="M20 -2 C 64 24, 36 76, 80 102" stroke="${o.seam ?? '#0F1115'}" stroke-width="7.5" fill="none"/><circle cx="74" cy="31" r="9" fill="${o.dot ?? '#D12A1B'}"/></svg>`; };
const curve = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
/** Ties two scoring buttons and undo to a game, and redraws after each change. */
function wire(p, g, draw) {
  $$('[data-pt]', p).forEach((b) => b.addEventListener('click', () => { const w = Number(b.dataset.pt), e = g.point(w); if (e) draw(e, w); }));
  $$('[data-undo]', p).forEach((b) => b.addEventListener('click', () => { if (g.winner !== null || g.past.length) { g.undo(); draw('undo', null); } }));
  draw('start', null);
}
const DIRECTIONS = [];
