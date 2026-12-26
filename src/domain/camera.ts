/**
 * A full pinhole camera worked out from the court lines alone.
 *
 * Seam Vision gives a homography between the picture and the court's ground plane. A real camera
 * maps the ground plane through K·[r1 r2 t], where K holds the focal length and r1, r2 are the
 * first two columns of its rotation. Assuming square pixels and the optical centre in the middle of
 * the frame (true for phones and TV cameras to within a few pixels), r1 ⟂ r2 and |r1| = |r2| fix the
 * focal length, and the rest follows: rotation, position, and the camera's height above the court.
 * With that, any 3D point (a ball in the air) can be projected into the picture, which is what
 * fitting real ball flights needs (domain/flight.ts).
 *
 * Coordinates: court metres, x across (±5.485 doubles), y along (+11.885 = the camera's end),
 * z up. Picture: normalised 0..1 (as in VisionResult), with the frame's pixel size for aspect.
 */

export type Vec3 = [number, number, number];
type Mat3 = number[][];

export interface Camera {
  /** Focal length in pixels. */
  f: number;
  width: number;
  height: number;
  /** World → camera rotation (columns: world x, y, z axes in camera coordinates). */
  R: Mat3;
  t: Vec3;
  /** Camera centre in court metres. */
  centre: Vec3;
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a: Vec3): number => Math.sqrt(dot(a, a));

function inv3(m: Mat3): Mat3 {
  const [a, b, c] = m[0];
  const [d, e, f] = m[1];
  const [g, h, i] = m[2];
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}

const col = (m: Mat3, j: number): Vec3 => [m[0][j], m[1][j], m[2][j]];

/**
 * Calibrate from `courtToNorm` (court metres on the ground → normalised picture). Returns null
 * when the homography can't come from a real camera (degenerate or the court seen edge-on).
 */
export function calibrate(courtToNorm: number[][], width: number, height: number): Camera | null {
  // Court → pixels, then move the optical centre to the origin.
  const G: Mat3 = [
    [courtToNorm[0][0] * width - courtToNorm[2][0] * width / 2, courtToNorm[0][1] * width - courtToNorm[2][1] * width / 2, courtToNorm[0][2] * width - courtToNorm[2][2] * width / 2],
    [courtToNorm[1][0] * height - courtToNorm[2][0] * height / 2, courtToNorm[1][1] * height - courtToNorm[2][1] * height / 2, courtToNorm[1][2] * height - courtToNorm[2][2] * height / 2],
    [courtToNorm[2][0], courtToNorm[2][1], courtToNorm[2][2]],
  ];
  const g1 = col(G, 0);
  const g2 = col(G, 1);
  const g3 = col(G, 2);
  // r1 ∝ (g1x/f, g1y/f, g1z): orthogonality and equal length each give f².
  const fOrth = -(g1[0] * g2[0] + g1[1] * g2[1]) / (g1[2] * g2[2]);
  const fNorm = (g1[0] ** 2 + g1[1] ** 2 - g2[0] ** 2 - g2[1] ** 2) / (g2[2] ** 2 - g1[2] ** 2);
  const candidates = [fOrth, fNorm].filter((x) => Number.isFinite(x) && x > 0);
  if (!candidates.length) return null;
  const f = Math.sqrt(candidates.length === 2 ? Math.sqrt(candidates[0] * candidates[1]) : candidates[0]);
  if (!(f > 50 && f < 50 * Math.max(width, height))) return null;
  const unK = (v: Vec3): Vec3 => [v[0] / f, v[1] / f, v[2]];
  let r1 = unK(g1);
  let r2 = unK(g2);
  let t = unK(g3);
  const lambda = 2 / (norm(r1) + norm(r2));
  r1 = scale(r1, lambda);
  r2 = scale(r2, lambda);
  t = scale(t, lambda);
  // The ground must be in front of the camera.
  if (t[2] < 0) {
    r1 = scale(r1, -1);
    r2 = scale(r2, -1);
    t = scale(t, -1);
  }
  // Make r1, r2 exactly orthonormal (split the error between them).
  const e = dot(r1, r2) / 2;
  let a = [r1[0] - e * r2[0], r1[1] - e * r2[1], r1[2] - e * r2[2]] as Vec3;
  let b = [r2[0] - e * r1[0], r2[1] - e * r1[1], r2[2] - e * r1[2]] as Vec3;
  a = scale(a, 1 / norm(a));
  b = scale(b, 1 / norm(b));
  let r3 = cross(a, b);
  const R0: Mat3 = [
    [a[0], b[0], r3[0]],
    [a[1], b[1], r3[1]],
    [a[2], b[2], r3[2]],
  ];
  // Camera centre C = −R⁻¹ t. "Up" must put the camera above the court.
  let centre = scale(matVec(inv3(R0), t), -1);
  if (centre[2] < 0) {
    r3 = scale(r3, -1);
    centre = [centre[0], centre[1], -centre[2]];
  }
  const R: Mat3 = [
    [a[0], b[0], r3[0]],
    [a[1], b[1], r3[1]],
    [a[2], b[2], r3[2]],
  ];
  return { f, width, height, R, t, centre };
}

function matVec(m: Mat3, v: Vec3): Vec3 {
  return [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]];
}

/** Project a court point (metres, z up) into the normalised picture; null behind the camera. */
export function project(cam: Camera, p: Vec3): [number, number] | null {
  const c = matVec(cam.R, p);
  const z = c[2] + cam.t[2];
  if (z <= 1e-6) return null;
  const u = (cam.f * (c[0] + cam.t[0])) / z + cam.width / 2;
  const v = (cam.f * (c[1] + cam.t[1])) / z + cam.height / 2;
  return [u / cam.width, v / cam.height];
}

/** The 3D point on the ray through a picture point at a given height above the court. */
export function backProject(cam: Camera, u: number, v: number, z: number): Vec3 | null {
  // Ray direction in world: R⁻¹ · K⁻¹ · (px, py, 1); camera centre is the origin of the ray.
  const px = (u * cam.width - cam.width / 2) / cam.f;
  const py = (v * cam.height - cam.height / 2) / cam.f;
  const d = matVec(inv3(cam.R), [px, py, 1]);
  if (Math.abs(d[2]) < 1e-9) return null;
  const k = (z - cam.centre[2]) / d[2];
  if (k <= 0) return null;
  return [cam.centre[0] + k * d[0], cam.centre[1] + k * d[1], z];
}

/** Build the ground homography a camera would produce (used by tests and to check a calibration). */
export function groundHomography(cam: Pick<Camera, 'f' | 'width' | 'height' | 'R' | 't'>): number[][] {
  const K: Mat3 = [
    [cam.f / cam.width, 0, 0.5],
    [0, cam.f / cam.height, 0.5],
    [0, 0, 1],
  ];
  const M: Mat3 = [
    [cam.R[0][0], cam.R[0][1], cam.t[0]],
    [cam.R[1][0], cam.R[1][1], cam.t[1]],
    [cam.R[2][0], cam.R[2][1], cam.t[2]],
  ];
  return K.map((row) => [0, 1, 2].map((j) => row[0] * M[0][j] + row[1] * M[1][j] + row[2] * M[2][j]));
}

/** A camera looking at the court from `centre`, aimed at `target` (for tests and simulations). */
export function lookAt(centre: Vec3, target: Vec3, f: number, width: number, height: number): Camera {
  const fwd = scale([target[0] - centre[0], target[1] - centre[1], target[2] - centre[2]] as Vec3, 1);
  const z = scale(fwd, 1 / norm(fwd));
  // Picture x to the right, y down.
  let x = cross(z, [0, 0, 1]);
  x = scale(x, 1 / norm(x));
  const y = cross(z, x);
  const R: Mat3 = [x, y, z]; // rows: camera axes in world coordinates
  const t = scale(matVec(R, centre), -1);
  return { f, width, height, R, t, centre };
}
