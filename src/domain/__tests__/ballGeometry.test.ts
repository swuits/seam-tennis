import { BALL_RADIUS, dotAt, restingTurn, SEAM_LOOP, seamPath, turn, TURN } from '../ballGeometry';

const points = (d: string) => [...d.matchAll(/([ML])(-?[\d.]+) (-?[\d.]+)/g)].map((m) => ({ cmd: m[1], x: Number(m[2]), y: Number(m[3]) }));

/** The logo's own curve, y → x, from its Bézier. */
const logo = Array.from({ length: 2001 }, (_, i) => {
  const t = i / 2000;
  const u = 1 - t;
  const f = (a: number, b: number, c: number, d: number) => u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d;
  return { x: f(20, 64, 36, 80), y: f(-2, 24, 76, 102) };
});
const offLogo = (p: { x: number; y: number }) => Math.min(...logo.map((q) => Math.hypot(p.x - q.x, p.y - q.y)));

test('the seam is one closed curve lying on the ball', () => {
  SEAM_LOOP.forEach((p) => expect(Math.hypot(p.x, p.y, p.z)).toBeCloseTo(BALL_RADIUS, 4));
  SEAM_LOOP.forEach((p, i) => {
    const q = SEAM_LOOP[(i + 1) % SEAM_LOOP.length];
    expect(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)).toBeLessThan(16);
  });
});

test.each([0, TURN, -2 * TURN])('at a whole turn (%f) the ball is exactly the logo', (angle) => {
  const path = points(seamPath(SEAM_LOOP, angle, 1.2));
  expect(path.filter((p) => p.cmd === 'M')).toHaveLength(1);
  path.forEach((p) => expect(offLogo(p)).toBeLessThan(0.1));
  const ys = path.map((p) => p.y);
  expect(Math.min(...ys)).toBeLessThan(8);
  expect(Math.max(...ys)).toBeGreaterThan(92);
  const dot = dotAt(angle, 1.2);
  expect(dot.cx).toBeCloseTo(74, 4);
  expect(dot.cy).toBeCloseTo(31, 4);
  expect(dot.r).toBeCloseTo(9, 4);
});

test('turning keeps every point on the ball, and the seam never jumps across it', () => {
  for (let a = 0; a < TURN; a += 0.05) {
    SEAM_LOOP.forEach((p) => {
      const q = turn(p, a, 1.2);
      expect(Math.hypot(q.x, q.y, q.z)).toBeCloseTo(BALL_RADIUS, 4);
    });
    const path = points(seamPath(SEAM_LOOP, a, 1.2));
    expect(path[0].cmd).toBe('M');
    path.forEach((p, i) => {
      expect(Math.hypot(p.x - 50, p.y - 50)).toBeLessThanOrEqual(BALL_RADIUS + 0.01);
      if (p.cmd === 'L') expect(Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y)).toBeLessThan(16);
    });
  }
});

test('the dot disappears round the back', () => {
  expect(dotAt(Math.PI, Math.PI / 2).r).toBe(0);
});

test('a flick coasts further the harder it is, and always rests on the logo', () => {
  expect(restingTurn(0.4, 0)).toBeCloseTo(0);
  expect(restingTurn(0.4, 14)).toBeCloseTo(TURN);
  expect(restingTurn(0, -14)).toBeCloseTo(-TURN);
  expect(restingTurn(0, 999)).toBeCloseTo(3 * TURN);
});
