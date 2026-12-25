import { cleanTrack, dropInterpolated, isMoving, linkTracklets, Sighting } from '../track';

const FPS = 30;

/** A ball moving in a gentle arc across the picture. */
function arc(t0: number, n: number, u0: number, v0: number, du: number, dv: number): Sighting[] {
  return Array.from({ length: n }, (_, i) => {
    const t = t0 + i / FPS;
    const s = i / FPS;
    return [t, u0 + du * s, v0 + dv * s + 0.4 * s * s] as const;
  });
}

describe('linking sightings into tracklets', () => {
  it('keeps one moving ball as one tracklet', () => {
    const ball = arc(0, 30, 0.3, 0.3, 0.2, 0.1);
    expect(linkTracklets(ball)).toHaveLength(1);
  });

  it('separates a ball lying still on the court from the ball in play, even when they alternate', () => {
    const play = arc(0, 30, 0.3, 0.3, 0.2, 0.1);
    // Every third frame the detector picks the still ball instead.
    const ball = play.map((s, i) => (i % 3 === 2 ? ([s[0], 0.8, 0.7] as const) : s));
    const tracks = linkTracklets(ball);
    const still = tracks.find((k) => k.every(([, u]) => u === 0.8))!;
    expect(still).toBeDefined();
    expect(isMoving(still)).toBe(false);
    const moving = tracks.filter((k) => isMoving(k));
    expect(moving).toHaveLength(1);
    expect(moving[0]).toHaveLength(20);
  });
});

describe('cleaning a track', () => {
  it('drops still balls and lone false detections, keeping the ball in play', () => {
    const play = arc(0, 45, 0.2, 0.25, 0.3, 0.2);
    const junk: Sighting[] = [
      [0.5, 0.9, 0.1], // a ball on the next court, one frame
      [1.0, 0.7, 0.8], // a still ball, seen a few times
      [1.1, 0.7, 0.8],
      [1.2, 0.7, 0.8],
      [1.3, 0.7, 0.8],
      [1.4, 0.7, 0.8],
    ];
    const ball = [...play, ...junk].sort((a, b) => a[0] - b[0]);
    const kept = cleanTrack(ball);
    expect(kept.flat()).toHaveLength(45);
    expect(kept.flat().every(([, u]) => u < 0.9 && u !== 0.7)).toBe(true);
  });

  it('keeps the busier of two moving balls seen at the same time', () => {
    const main = arc(0, 40, 0.2, 0.3, 0.3, 0.1);
    const other = arc(0.4, 6, 0.85, 0.2, -0.2, 0.3); // a short flight on the next court
    const ball = [...main, ...other].sort((a, b) => a[0] - b[0]);
    const kept = cleanTrack(ball);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toHaveLength(40);
  });
});

describe('removing gap-filled sightings', () => {
  it('drops straight-line fill between real sightings and keeps the curved real ones', () => {
    const real = arc(0, 10, 0.3, 0.3, 0.3, -0.5);
    // A two-frame gap filled by a straight line between frames 4 and 7.
    const a = real[4];
    const b = real[7];
    const fill: Sighting[] = [1, 2].map((k) => [a[0] + k / FPS, a[1] + ((b[1] - a[1]) * k) / 3, a[2] + ((b[2] - a[2]) * k) / 3] as const);
    const ball = [...real.slice(0, 5), ...fill, ...real.slice(7)];
    const out = dropInterpolated(ball);
    expect(out).toHaveLength(8);
    expect(out.map((s) => s[0])).toEqual([...real.slice(0, 5), ...real.slice(7)].map((s) => s[0]));
  });
});
