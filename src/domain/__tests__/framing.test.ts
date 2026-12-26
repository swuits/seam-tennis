import { findCourt, findCourtInSlices } from '../capture/court';
import { checkFraming, courtIssue, isMoving, Motion, movedBy, rollOf } from '../capture/framing';
import { drawCourt, random, randomScene, Scene } from '@/test/syntheticCourt';

const W = 640, H = 360;
const GOOD: Scene = { back: 8, up: 3.5, side: 0, fov: 104, pan: 0, down: 12, roll: 0, ground: 90, paint: 230, noise: 8, shadows: 1, clutter: 3, seed: 1 };
const clear = drawCourt(GOOD, W, H, 2);
const issueSeen = (s: Scene) => {
  const view = findCourt(drawCourt(s, W, H, 2).image);
  return view ? courtIssue(view) : 'noCourt';
};

describe('finding the court', () => {
  test('puts the corners within 1% of the picture on a clear view', () => {
    const { image, corners } = clear;
    const view = findCourt(image)!;
    view.corners.forEach((c, i) => expect(Math.hypot(c.x - corners[i].x, c.y - corners[i].y)).toBeLessThan(0.01));
  });

  // The full measurement (200 scenes) is in docs/CAPTURE.md; this guards it against regressions.
  test('advice is right on varied courts, light and phone positions, and never falsely good', () => {
    let found = 0, right = 0, falselyGood = 0;
    const scenes = 7;
    for (let i = 0; i < scenes; i++) {
      const { image, corners } = drawCourt(randomScene(5000 + i), W, H, 2);
      const view = findCourt(image);
      if (!view) continue;
      const truth = courtIssue({ corners: corners as never, score: 1 });
      const said = courtIssue(view);
      found++;
      if (said === truth) right++;
      if (said === null && truth !== null) falselyGood++;
    }
    expect(found / scenes).toBeGreaterThanOrEqual(0.8);
    expect(right / found).toBeGreaterThanOrEqual(0.85);
    expect(falselyGood).toBe(0);
  });

  test('does not see courts in noise or an empty picture', () => {
    const rnd = random(7);
    expect(findCourt({ width: W, height: H, data: new Uint8Array(W * H).fill(120) })).toBeNull();
    expect(findCourt({ width: W, height: H, data: Uint8Array.from({ length: W * H }, () => rnd() * 255) })).toBeNull();
  });

  test('searching in slices gives the same answer and lets taps through', async () => {
    const { image } = clear;
    let taps = 0;
    const timer = setInterval(() => taps++, 1);
    const view = await findCourtInSlices(image, 4);
    clearInterval(timer);
    expect(view).toEqual(findCourt(image));
    expect(taps).toBeGreaterThan(3);
  });
});

describe('advice', () => {
  test('a whole court is good', () => expect(courtIssue(findCourt(clear.image)!)).toBeNull());
  test('turn towards the side that is cut off', () => {
    expect(issueSeen({ ...GOOD, pan: 22 })).toBe('turnLeft');
    expect(issueSeen({ ...GOOD, pan: -22 })).toBe('turnRight');
  });
  test('too close for the lens', () => expect(issueSeen({ ...GOOD, back: 5, fov: 65 })).toBe('tooClose'));

  const corners = (dx: number, dy: number, scale = 1) => ({
    score: 1,
    corners: [[0.35, 0.3], [0.65, 0.3], [0.95, 0.9], [0.05, 0.9]].map(([x, y]) => ({ x: (x - 0.5) * scale + 0.5 + dx, y: (y - 0.5) * scale + 0.5 + dy })) as never,
  });
  test('up, down and distance', () => {
    expect(courtIssue(corners(0, 0.2))).toBe('tiltDown');
    expect(courtIssue(corners(0, -0.4))).toBe('tiltUp');
    expect(courtIssue(corners(0, 0, 0.3))).toBe('tooFar');
    expect(courtIssue(corners(0, 0))).toBeNull();
  });

  const still = (m: Motion) => Array.from({ length: 8 }, () => m);
  const LEVEL = { x: -0.98, y: 0, z: -0.2 };
  const say = (motion: Motion[], ...[view, canZoomOut = false]: [Parameters<typeof checkFraming>[0]['view']?, boolean?]) => checkFraming({ view, motion, canZoomOut });

  test('the phone itself comes first: sideways, still, level', () => {
    expect(say(still({ x: 0, y: -1, z: 0 })).issue).toBe('portrait');
    expect(say(still({ x: 0.98, y: 0.17, z: 0 }))).toEqual({ issue: 'tilted', text: 'Level the phone. It’s tilted 10°.' });
    expect(say(Array.from({ length: 8 }, (_, i) => ({ ...LEVEL, z: i % 2 ? 0.1 : -0.1 }))).issue).toBe('moving');
    expect(say(still(LEVEL), corners(0, 0)).issue).toBeNull();
    expect(rollOf({ x: 1, y: 0, z: 0 })).toBe(0);
    expect(isMoving([])).toBe(false);
  });

  test('every situation has clear words', () => {
    expect(say([], undefined).text).toMatch(/Looking/);
    expect(say([], null).text).toMatch(/Can’t see the court lines/);
    expect(say([], 'blind')).toEqual({ issue: null, text: 'Check that the whole court is in view.' });
    expect(say([], corners(0, 0, 1.3), true).text).toMatch(/0\.5×/);
    expect(say([], corners(0, 0, 1.3)).text).toMatch(/Move the phone back/);
    expect(say([], corners(0.2, 0)).text).toMatch(/right/);
    expect(say([], corners(-0.2, 0)).text).toMatch(/left/);
    expect(say([], corners(0, 0.2)).text).toMatch(/down/);
    expect(say([], corners(0, -0.4)).text).toMatch(/up/);
    expect(say([], corners(0, 0, 0.3)).text).toMatch(/small/);
    expect(say([], corners(0, 0)).text).toBe('Whole court in view.');
  });

  test('measures how far the phone was knocked', () => {
    expect(movedBy(LEVEL, LEVEL)).toBeCloseTo(0);
    expect(movedBy({ x: 1, y: 0, z: 0 }, { x: Math.cos(0.1), y: Math.sin(0.1), z: 0 })).toBeCloseTo(5.73, 1);
    expect(movedBy({ x: 0, y: 0, z: 0 }, LEVEL)).toBe(0);
  });
});
