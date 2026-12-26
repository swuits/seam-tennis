import { backProject, calibrate, groundHomography, lookAt, project, Vec3 } from '../camera';

const applyH = (h: number[][], x: number, y: number): [number, number] => {
  const w = h[2][0] * x + h[2][1] * y + h[2][2];
  return [(h[0][0] * x + h[0][1] * y + h[0][2]) / w, (h[1][0] * x + h[1][1] * y + h[1][2]) / w];
};

describe('camera calibration from the court', () => {
  const setups: [string, Vec3, Vec3, number, number, number][] = [
    ['phone on the back fence', [0.5, 17, 3.2], [0, 0, 0], 900, 1280, 720],
    ['high broadcast camera', [0, 32, 12], [0, 0, 0], 2600, 1920, 1080],
    ['phone off to one side, portrait-ish crop', [-3, 15, 2.2], [0, -3, 0], 700, 960, 540],
  ];

  it.each(setups)('recovers focal length and camera position: %s', (_name, centre, target, f, w, h) => {
    const truth = lookAt(centre, target, f, w, h);
    const H = groundHomography(truth);
    const cam = calibrate(H, w, h)!;
    expect(cam).not.toBeNull();
    expect(cam.f).toBeCloseTo(f, -1);
    cam.centre.forEach((c, i) => expect(c).toBeCloseTo(centre[i], 1));
  });

  it('projects ground points exactly where the homography does, and balls in the air above them', () => {
    const truth = lookAt([0.5, 17, 3.2], [0, 0, 0], 900, 1280, 720);
    const H = groundHomography(truth);
    const cam = calibrate(H, 1280, 720)!;
    for (const [x, y] of [
      [0, 0],
      [4.1, 6.4],
      [-5.485, -11.885],
    ]) {
      const p = project(cam, [x, y, 0])!;
      const q = applyH(H, x, y);
      expect(p[0]).toBeCloseTo(q[0], 6);
      expect(p[1]).toBeCloseTo(q[1], 6);
    }
    // A ball 1 m up appears higher in the picture than the spot under it.
    const ground = project(cam, [0, -6, 0])!;
    const air = project(cam, [0, -6, 1])!;
    expect(air[1]).toBeLessThan(ground[1]);
  });

  it('back-projects a picture point to the right height', () => {
    const cam = lookAt([0.5, 17, 3.2], [0, 0, 0], 900, 1280, 720);
    const p: Vec3 = [1.2, -4, 1.5];
    const [u, v] = project(cam, p)!;
    const back = backProject(cam, u, v, 1.5)!;
    back.forEach((c, i) => expect(c).toBeCloseTo(p[i], 6));
  });

  it('rejects a homography no real camera could produce', () => {
    expect(calibrate([[1, 0, 0], [0, 1, 0], [0, 0, 1]], 1280, 720)).toBeNull();
  });
});
