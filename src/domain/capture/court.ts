/**
 * Finds the tennis court in one small grey picture, so the app can say whether all of it is in
 * view. Classical and small enough for the JS thread; the trained court model runs on the Mac.
 *
 * After Farin et al., "Robust camera calibration for sport videos using court models" (2004):
 *  1. pick pixels that are brighter than what is on both sides of them (painted lines are thin);
 *  2. find straight lines among them (Hough transform);
 *  3. try pairs of across-court and along-court lines against the known court layout, and keep the
 *     camera position whose projected lines best match the line pixels.
 */

export interface GreyImage {
  width: number;
  height: number;
  /** One byte per pixel, row by row. */
  data: Uint8Array | Uint8ClampedArray;
}

export interface Pt {
  x: number;
  y: number;
}

export interface CourtView {
  /** Doubles corners as fractions of the picture (can lie outside 0..1): far left, far right, near right, near left. */
  corners: [Pt, Pt, Pt, Pt];
  /** Share of the court's in-view lines that were really seen, 0..1. */
  score: number;
}

interface Line {
  /** Normal form: x·c + y·s = rho. */
  c: number;
  s: number;
  rho: number;
  votes: number;
}

/** Court metres: x across, y along, origin at the net, far side negative (as in Seam Vision). */
const HALF_LENGTH = 11.885;
const SERVICE = 6.4;
const SINGLES = 4.115;
const DOUBLES = 5.485;
const ACROSS = [-HALF_LENGTH, -SERVICE, SERVICE, HALF_LENGTH];
const ALONG = [-DOUBLES, -SINGLES, 0, SINGLES, DOUBLES];

type Mat = number[];

/* ------------------------------------------------------------------ 1. Line pixels */

/** Least brightness step for a painted line, and how far above the picture's own grain it must be. */
const MIN_EDGE = 9;
const EDGE_OVER_GRAIN = 3.2;

/** 3×3 binomial blur: halves sensor noise and keeps lines a pixel or two wide. */
function blur({ width: w, height: h, data }: GreyImage): Float32Array {
  const out = Float32Array.from(data);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      out[i] =
        (4 * data[i] + 2 * (data[i - 1] + data[i + 1] + data[i - w] + data[i + w]) + data[i - w - 1] + data[i - w + 1] + data[i + w - 1] + data[i + w + 1]) / 16;
    }
  }
  return out;
}

function linePixels(img: GreyImage): Uint8Array {
  const { width: w, height: h } = img;
  const data = blur(img);
  const out = new Uint8Array(w * h);
  const reach = Math.max(3, Math.round(w / 100));
  const step = new Float32Array(w * h);
  const grain: number[] = [];
  for (let y = reach; y < h - reach; y++) {
    for (let x = reach; x < w - reach; x++) {
      const i = y * w + x;
      const v = data[i];
      const l = data[i - reach], r = data[i + reach], u = data[i - reach * w], d = data[i + reach * w];
      step[i] = Math.max(v - Math.max(l, r), v - Math.max(u, d));
      if ((x * 7 + y * 13) % 11 === 0) grain.push(Math.abs(v - (l + r) / 2));
    }
  }
  grain.sort((p, q) => p - q);
  const edge = Math.max(MIN_EDGE, EDGE_OVER_GRAIN * (grain[Math.floor(grain.length * 0.4)] ?? 0));
  for (let y = reach; y < h - reach; y++) {
    for (let x = reach; x < w - reach; x++) {
      const i = y * w + x;
      // Keep the crest of the line only, so a wide near line doesn't become a slab.
      const crest = (data[i] >= data[i - 1] && data[i] >= data[i + 1]) || (data[i] >= data[i - w] && data[i] >= data[i + w]);
      if (step[i] > edge && crest) out[i] = 1;
    }
  }
  return out;
}

/** Grow line pixels by one, so a projected line may be a pixel off. */
function dilate(px: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(px.length);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (px[i] || px[i - 1] || px[i + 1] || px[i - w] || px[i + w]) out[i] = 1;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ 2. Straight lines */

const ANGLES = 180;
const MAX_ACROSS = 8;
const MAX_ALONG = 10;

const VOTE_ROWS = 8;

// The heavy loops live outside the generators: Babel turns generators into slow state machines.
function vote(votes: Uint16Array, px: Uint8Array, w: number, from: number, to: number, cos: Float32Array, sin: Float32Array, rows: number): void {
  const half = (rows - 1) / 2 + 0.5;
  for (let y = from; y < to; y++) {
    for (let x = 0; x < w; x++) {
      if (px[y * w + x] === 0) continue;
      for (let a = 0, row = 0; a < ANGLES; a++, row += rows) votes[row + ((x * cos[a] + y * sin[a] + half) | 0)]++;
    }
  }
}

function strongest(votes: Uint16Array): number {
  let best = 0, at = 0;
  for (let i = 0; i < votes.length; i++) {
    if (votes[i] > best) {
      best = votes[i];
      at = i;
    }
  }
  return at;
}

function* findLines(px: Uint8Array, w: number, h: number): Generator<void, Line[]> {
  const diag = Math.ceil(Math.hypot(w, h));
  const rows = diag * 2 + 1;
  const votes = new Uint16Array(ANGLES * rows);
  const cos = Float32Array.from({ length: ANGLES }, (_, a) => Math.cos((a * Math.PI) / ANGLES));
  const sin = Float32Array.from({ length: ANGLES }, (_, a) => Math.sin((a * Math.PI) / ANGLES));
  for (let y = 0; y < h; y += VOTE_ROWS) {
    vote(votes, px, w, y, Math.min(h, y + VOTE_ROWS), cos, sin, rows);
    yield;
  }
  const lines: Line[] = [];
  const least = w * 0.09;
  // Repeatedly take the strongest line and clear its neighbourhood.
  for (let n = 0; n < 40; n++) {
    yield;
    const at = strongest(votes);
    const best = votes[at];
    if (best < least) break;
    const a = Math.floor(at / rows);
    const r = at % rows;
    lines.push(refine(px, w, h, { c: cos[a], s: sin[a], rho: r - diag, votes: best }));
    for (let da = -4; da <= 4; da++) {
      const wrapped = a + da < 0 || a + da >= ANGLES;
      const aa = (a + da + ANGLES) % ANGLES;
      const centre = wrapped ? 2 * diag - r : r;
      for (let dr = -4; dr <= 4; dr++) {
        const rr = centre + dr;
        if (rr >= 0 && rr < rows) votes[aa * rows + rr] = 0;
      }
    }
  }
  return lines;
}

/** Least-squares fit through the line's own pixels: the Hough grid alone is too coarse. */
function refine(px: Uint8Array, w: number, h: number, line: Line): Line {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
  const add = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= w || y >= h || !px[y * w + x]) return;
    n++; sx += x; sy += y; sxx += x * x; sxy += x * y; syy += y * y;
  };
  const flat = Math.abs(line.s) > Math.abs(line.c);
  const span = flat ? w : h;
  for (let i = 0; i < span; i++) {
    const mid = Math.round(flat ? (line.rho - i * line.c) / line.s : (line.rho - i * line.s) / line.c);
    for (let d = -1; d <= 1; d++) add(flat ? i : mid + d, flat ? mid + d : i);
  }
  if (n < 8) return line;
  const mx = sx / n, my = sy / n;
  const angle = 0.5 * Math.atan2(2 * (sxy / n - mx * my), sxx / n - mx * mx - (syy / n - my * my));
  const c = -Math.sin(angle), s = Math.cos(angle);
  return { c, s, rho: mx * c + my * s, votes: line.votes };
}

const meet = (a: Line, b: Line): Pt | null => {
  const d = a.c * b.s - a.s * b.c;
  return Math.abs(d) < 1e-3 ? null : { x: (a.rho * b.s - b.rho * a.s) / d, y: (a.c * b.rho - b.c * a.rho) / d };
};

/* ------------------------------------------------------------------ 3. Fit the court */

/** Homography from the unit square (0,0) (1,0) (1,1) (0,1) to four picture points (Heckbert, 1989). */
function squareTo(p: readonly Pt[]): Mat | null {
  const dx1 = p[1].x - p[2].x, dx2 = p[3].x - p[2].x, dx3 = p[0].x - p[1].x + p[2].x - p[3].x;
  const dy1 = p[1].y - p[2].y, dy2 = p[3].y - p[2].y, dy3 = p[0].y - p[1].y + p[2].y - p[3].y;
  const d = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(d) < 1e-6) return null;
  const g = (dx3 * dy2 - dx2 * dy3) / d, k = (dx1 * dy3 - dx3 * dy1) / d;
  return [p[1].x - p[0].x + g * p[1].x, p[3].x - p[0].x + k * p[3].x, p[0].x, p[1].y - p[0].y + g * p[1].y, p[3].y - p[0].y + k * p[3].y, p[0].y, g, k, 1];
}

/** The same, from the court rectangle x1..x2 by y1..y2 in metres. */
function courtTo(q: Mat, x1: number, x2: number, y1: number, y2: number): Mat {
  const sx = 1 / (x2 - x1), sy = 1 / (y2 - y1);
  const a = q[0] * sx, b = q[1] * sy, d = q[3] * sx, e = q[4] * sy, g = q[6] * sx, k = q[7] * sy;
  return [a, b, q[2] - a * x1 - b * y1, d, e, q[5] - d * x1 - e * y1, g, k, q[8] - g * x1 - k * y1];
}

const depth = (h: Mat, x: number, y: number): number => h[6] * x + h[7] * y + h[8];

export function project(h: Mat, x: number, y: number): Pt {
  const d = depth(h, x, y);
  return { x: (h[0] * x + h[1] * y + h[2]) / d, y: (h[3] * x + h[4] * y + h[5]) / d };
}

/** Points along every painted line, in metres. Each line counts by its length. */
const MODEL: readonly (Pt & { line: number })[] = (() => {
  const line = (a: Pt, b: Pt): Pt[][] => {
    const n = Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 0.6);
    return [Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }))];
  };
  return [
    ...[-1, 1].flatMap((k) => line({ x: -DOUBLES, y: k * HALF_LENGTH }, { x: DOUBLES, y: k * HALF_LENGTH })),
    ...[-1, 1].flatMap((k) => line({ x: -SINGLES, y: k * SERVICE }, { x: SINGLES, y: k * SERVICE })),
    ...[-DOUBLES, -SINGLES, SINGLES, DOUBLES].flatMap((x) => line({ x, y: -HALF_LENGTH }, { x, y: HALF_LENGTH })),
    ...line({ x: 0, y: -SERVICE }, { x: 0, y: SERVICE }),
  ].flatMap((points, id) => points.map((p) => ({ ...p, line: id })));
})();

/** Focal length range as a share of picture width: fields of view from about 115° to 40°. */
const FOCAL_MIN = 0.32;
const FOCAL_MAX = 1.4;
/** Metres. */
const HEIGHT_MIN = 0.8;
const HEIGHT_MAX = 15;
/** Metres from the net, and to either side of the centre line. */
const BACK_MIN = HALF_LENGTH + 0.5;
const BACK_MAX = HALF_LENGTH + 30;
const CAMERA_SIDE = 9;
/** Metres in front of the camera. */
const MIN_DEPTH = 0.3;
const MAX_ROLL = Math.sin((20 * Math.PI) / 180);

/**
 * Could a phone behind the baseline see the court like this? Works out the lens and where the
 * camera stands from the homography (square pixels, lens centred), and checks both make sense.
 * Without this, squashing the whole court onto one bright stripe scores beautifully.
 */
function plausible(h: Mat, w: number, hgt: number): boolean {
  // Plain numbers throughout: this runs tens of thousands of times per picture.
  const cx = w / 2, cy = hgt / 2;
  // Columns with the origin moved to the picture centre.
  const a0 = h[0] - cx * h[6], a1 = h[3] - cy * h[6], a2 = h[6];
  const b0 = h[1] - cx * h[7], b1 = h[4] - cy * h[7], b2 = h[7];
  // Both court axes are unit length, which fixes the focal length.
  const f2 = (b0 * b0 + b1 * b1 - a0 * a0 - a1 * a1) / (a2 * a2 - b2 * b2);
  const fMin = FOCAL_MIN * w, fMax = FOCAL_MAX * w;
  if (!(f2 > fMin * fMin && f2 < fMax * fMax)) return false;
  const f = Math.sqrt(f2);
  const k = (h[8] > 0 ? 1 : -1) / Math.hypot(a0 / f, a1 / f, a2);
  const x0 = (a0 / f) * k, x1 = (a1 / f) * k, x2 = a2 * k;
  if (x0 < 0.7 || Math.abs(x1) > MAX_ROLL) return false;
  const y0 = (b0 / f) * k, y1 = (b1 / f) * k, y2 = b2 * k;
  // ...and at right angles.
  if (Math.abs(x0 * y0 + x1 * y1 + x2 * y2) > 0.12) return false;
  const o0 = ((h[2] - cx * h[8]) / f) * k, o1 = ((h[5] - cy * h[8]) / f) * k, o2 = h[8] * k;
  const up = (x1 * y2 - x2 * y1) * o0 + (x2 * y0 - x0 * y2) * o1 + (x0 * y1 - x1 * y0) * o2;
  const back = -(y0 * o0 + y1 * o1 + y2 * o2), side = -(x0 * o0 + x1 * o1 + x2 * o2);
  return (
    up > HEIGHT_MIN && up < HEIGHT_MAX &&
    back > BACK_MIN && back < BACK_MAX &&
    Math.abs(side) < CAMERA_SIDE &&
    // The whole court is in front of the camera.
    o2 - DOUBLES * Math.abs(x2) - HALF_LENGTH * Math.abs(y2) > MIN_DEPTH
  );
}

const LINES = 9;
/** How far beside a line to look for the dark ground that should be there. */
const BESIDE = 4;

interface Fit {
  /** On-line share minus beside-line share, over the lines in view. Texture scores near zero. */
  score: number;
  /** Matched length in pixels, less a charge for what is missing: prefers a big court to a lucky small one. */
  weight: number;
  /** Painted lines clearly present, of the 9. */
  lines: number;
  /** Share of the court in view. */
  inView: number;
}

function match(h: Mat, px: Uint8Array, w: number, hgt: number, step: number): Fit {
  const on = new Float32Array(LINES), off = new Float32Array(LINES), seen = new Float32Array(LINES);
  let total = 0, length = 0, gain = 0;
  let prev: Pt | null = null;
  let prevLine = -1;
  const inside = (x: number, y: number): boolean => x >= 3 && y >= 3 && x < w - 3 && y < hgt - 3;
  for (let i = 0; i < MODEL.length; i += step) {
    const m = MODEL[i];
    total++;
    if (depth(h, m.x, m.y) * h[8] <= 0) {
      prev = null;
      continue;
    }
    const p = project(h, m.x, m.y);
    const from = m.line === prevLine ? prev : null;
    prev = p;
    prevLine = m.line;
    if (!from || !inside(p.x, p.y)) continue;
    const dx = p.x - from.x, dy = p.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * BESIDE, ny = (dx / len) * BESIDE;
    const at = (x: number, y: number): number => (inside(x, y) ? px[Math.round(y) * w + Math.round(x)] : 0);
    const hit = at(p.x, p.y);
    const beside = (at(p.x + nx, p.y + ny) + at(p.x - nx, p.y - ny)) / 2;
    seen[m.line]++;
    on[m.line] += hit;
    off[m.line] += beside;
    const pixels = Math.min(len, 40);
    length += pixels;
    gain += pixels * (hit - beside);
  }
  let lines = 0, inView = 0;
  for (let k = 0; k < LINES; k++) {
    inView += seen[k];
    if (seen[k] >= 3 && (on[k] - off[k]) / seen[k] > 0.5) lines++;
  }
  const score = length ? gain / length : 0;
  return { score, weight: gain - length * 0.45, lines, inView: inView / total };
}

const MIN_IN_VIEW = 0.35;
const QUICK_STEP = 4;
const QUICK_SCORE = 0.4;
/** Below this the "court" is as likely to be fences and shadows. */
export const MIN_COURT_SCORE = 0.62;
const MIN_LINES = 5;

/** Move the fit onto the actual line pixels: each model point looks a few pixels to either side. */
function polish(start: Mat, px: Uint8Array, w: number, hgt: number): Mat {
  let h = start;
  for (const reach of [4, 3, 2]) {
    const from: Pt[] = [], to: Pt[] = [];
    for (let i = 1; i < MODEL.length; i++) {
      const m = MODEL[i], q = MODEL[i - 1];
      if (m.line !== q.line || depth(h, m.x, m.y) * h[8] <= 0 || depth(h, q.x, q.y) * h[8] <= 0) continue;
      const p = project(h, m.x, m.y), o = project(h, q.x, q.y);
      const len = Math.hypot(p.x - o.x, p.y - o.y) || 1;
      const nx = -(p.y - o.y) / len, ny = (p.x - o.x) / len;
      let sum = 0, n = 0;
      for (let d = -reach; d <= reach; d++) {
        const x = Math.round(p.x + nx * d), y = Math.round(p.y + ny * d);
        if (x >= 0 && y >= 0 && x < w && y < hgt && px[y * w + x]) {
          sum += d;
          n++;
        }
      }
      if (n === 0 || n > 4) continue;
      from.push(m);
      to.push({ x: p.x + (nx * sum) / n, y: p.y + (ny * sum) / n });
    }
    const next = from.length >= 20 ? leastSquares(from, to, w) : null;
    if (!next) break;
    h = next;
  }
  return h;
}

/** Homography that best takes many points to their picture positions (normal equations). */
function leastSquares(from: readonly Pt[], to: readonly Pt[], w: number): Mat | null {
  const m = Array.from({ length: 8 }, () => new Array<number>(9).fill(0));
  // Similar magnitudes on both sides keep the arithmetic stable.
  const S = 10;
  from.forEach((p, i) => {
    const x = p.x / S, y = p.y / S, u = to[i].x / w, v = to[i].y / w;
    for (const row of [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]]) {
      for (let r = 0; r < 8; r++) for (let c = 0; c < 9; c++) m[r][c] += row[r] * row[c];
    }
  });
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-10) return null;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let k = col; k < 9; k++) m[r][k] -= f * m[col][k];
    }
  }
  const v = m.map((row, i) => row[8] / row[i]);
  return [(v[0] * w) / S, (v[1] * w) / S, v[2] * w, (v[3] * w) / S, (v[4] * w) / S, v[5] * w, v[6] / S, v[7] / S, 1];
}

const pairs = <T,>(list: readonly T[]): [T, T][] => list.flatMap((a, i) => list.slice(i + 1).map((b): [T, T] => [a, b]));

const ACROSS_PAIRS = pairs(ACROSS);
const ALONG_PAIRS = pairs(ALONG);

interface Best {
  h: Mat | null;
  weight: number;
}

/** Four crossing lines could be many parts of the court: try them all, and keep the best so far. */
function tryCourts(square: Mat, before: Best, near: Uint8Array, w: number, h: number): Best {
  let best = before;
  for (let i = 0; i < ACROSS_PAIRS.length; i++) {
    for (let j = 0; j < ALONG_PAIRS.length; j++) {
      const hm = courtTo(square, ALONG_PAIRS[j][0], ALONG_PAIRS[j][1], ACROSS_PAIRS[i][0], ACROSS_PAIRS[i][1]);
      if (!plausible(hm, w, h)) continue;
      const quick = match(hm, near, w, h, QUICK_STEP);
      if (quick.score < QUICK_SCORE || quick.weight * 1.3 + 20 < best.weight) continue;
      const m = match(hm, near, w, h, 1);
      if (m.inView >= MIN_IN_VIEW && m.weight > best.weight) best = { h: hm, weight: m.weight };
    }
  }
  return best;
}

/** Runs a search in slices of a few milliseconds, so the screen keeps responding to taps. */
export async function findCourtInSlices(img: GreyImage, sliceMs = 8): Promise<CourtView | null> {
  const search = courtSearch(img);
  let until = Date.now() + sliceMs;
  for (;;) {
    const step = search.next();
    if (step.done) return step.value;
    if (Date.now() < until) continue;
    await new Promise((resolve) => setTimeout(resolve, 0));
    until = Date.now() + sliceMs;
  }
}

export function findCourt(img: GreyImage): CourtView | null {
  const search = courtSearch(img);
  for (;;) {
    const step = search.next();
    if (step.done) return step.value;
  }
}

function* courtSearch(img: GreyImage): Generator<void, CourtView | null> {
  const { width: w, height: h } = img;
  const px = linePixels(img);
  yield;
  const near = dilate(px, w, h);
  yield;
  const lines = yield* findLines(px, w, h);
  // Seen from behind the baseline, across-court lines are nearly level.
  const level = (l: Line): boolean => Math.abs(l.c) < 0.3;
  const yAt = (l: Line): number => (l.rho - (w / 2) * l.c) / l.s;
  const xAt = (l: Line): number => (l.rho - h * l.s) / (l.c || 1e-6);
  const across = lines.filter(level).slice(0, MAX_ACROSS).sort((a, b) => yAt(a) - yAt(b));
  const along = lines.filter((l) => !level(l)).slice(0, MAX_ALONG).sort((a, b) => xAt(a) - xAt(b));

  let best: Best = { h: null, weight: 0 };
  for (const [a1, a2] of pairs(across)) {
    for (const [s1, s2] of pairs(along)) {
      yield;
      const corners = [meet(a1, s1), meet(a1, s2), meet(a2, s2), meet(a2, s1)];
      if (corners.some((p) => !p)) continue;
      const to = corners as Pt[];
      if (to[1].x <= to[0].x || to[2].x <= to[3].x) continue;
      const square = squareTo(to);
      if (!square) continue;
      best = tryCourts(square, best, near, w, h);
    }
  }
  if (!best.h) return null;
  const polished = polish(best.h, px, w, h);
  const fits = [polished, best.h].filter((m) => plausible(m, w, h)).map((m) => ({ h: m, fit: match(m, near, w, h, 1) }));
  fits.sort((p, q) => q.fit.weight - p.fit.weight);
  const winner = fits[0];
  if (!winner || winner.fit.score < MIN_COURT_SCORE || winner.fit.lines < MIN_LINES) return null;
  const at = (x: number, y: number): Pt => {
    const p = project(winner.h, x, y);
    return { x: p.x / w, y: p.y / h };
  };
  return {
    corners: [at(-DOUBLES, -HALF_LENGTH), at(DOUBLES, -HALF_LENGTH), at(DOUBLES, HALF_LENGTH), at(-DOUBLES, HALF_LENGTH)],
    score: winner.fit.score,
  };
}
