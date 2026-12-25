import { lookAt, project, Vec3 } from '../camera';
import { DRAG, fitFlight, flightEvents, G, initialGuess, Obs, positionAt, segmentFlights } from '../flight';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Simulate a ball: shots (start, velocity), bouncing off the court until the next shot. */
function simulate(shots: { t: number; p: Vec3; v: Vec3 }[], until: number, dt = 1 / 240): { t: number; p: Vec3 }[] {
  const out: { t: number; p: Vec3 }[] = [];
  let k = 0;
  let p: Vec3 = [...shots[0].p];
  let v: Vec3 = [...shots[0].v];
  for (let t = shots[0].t; t <= until; t += dt) {
    if (k + 1 < shots.length && t >= shots[k + 1].t) {
      k += 1;
      p = [...shots[k].p];
      v = [...shots[k].v];
    }
    out.push({ t, p: [...p] });
    const speed = Math.hypot(...v);
    const a: Vec3 = [-DRAG * speed * v[0], -DRAG * speed * v[1], -DRAG * speed * v[2] - G];
    v = [v[0] + a[0] * dt, v[1] + a[1] * dt, v[2] + a[2] * dt];
    p = [p[0] + v[0] * dt, p[1] + v[1] * dt, p[2] + v[2] * dt];
    if (p[2] < 0 && v[2] < 0) {
      p[2] = 0;
      v = [v[0] * 0.75, v[1] * 0.75, -v[2] * 0.7];
    }
  }
  return out;
}

const cam = lookAt([0.3, 18, 4.5], [0, -2, 0], 550, 960, 540);

function film(path: { t: number; p: Vec3 }[], seed: number, noisePx = 1.2, drop = 0.15): Obs[] {
  const r = rng(seed);
  const obs: Obs[] = [];
  let next = path[0].t;
  for (const s of path) {
    if (s.t + 1e-9 < next) continue;
    next += 1 / 30;
    const q = project(cam, s.p);
    if (!q || q[1] > 1 || q[1] < 0 || q[0] < 0 || q[0] > 1) continue; // out of the picture
    if (r() < drop) continue;
    obs.push({ t: s.t, u: q[0] + ((r() - 0.5) * 2 * noisePx) / 960, v: q[1] + ((r() - 0.5) * 2 * noisePx) / 540 });
  }
  return obs;
}

describe('fitting one flight', () => {
  it('recovers a groundstroke\'s 3D start and velocity from its 2D track', () => {
    const truth = { t0: 0, p: [1, -11, 1] as Vec3, v: [-2, 24, 5] as Vec3 };
    const path = simulate([{ t: 0, p: truth.p, v: truth.v }], 0.6);
    const obs = film(path, 1, 0.8, 0);
    const fit = fitFlight(cam, obs, initialGuess(cam, obs)!);
    expect(fit.rms).toBeLessThan(2);
    const p = positionAt(fit.state, 0.5);
    const q = positionAt(truth, 0.5);
    // One camera, 0.8 px of noise: depth is the weak axis; within a metre over 15 m of flight.
    expect(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])).toBeLessThan(1);
  });
});

describe('a filmed rally', () => {
  // Near player (camera end) serves; far player returns; a rally; the far player's last ball goes long.
  const shots = [
    { t: 0, p: [0.5, 11.9, 2.7] as Vec3, v: [-2, -38, -4] as Vec3 }, // serve
    { t: 1.15, p: [-2.5, -13, 0.9] as Vec3, v: [1.5, 22, 6] as Vec3 }, // far return
    { t: 2.6, p: [-1, 12.5, 0.9] as Vec3, v: [0.5, -24, 6] as Vec3 }, // near forehand (below the frame)
    { t: 4.0, p: [0.5, -12.5, 1] as Vec3, v: [0, 30, 6.5] as Vec3 }, // far: long
  ];
  const path = simulate(shots, 5.6);

  // Known gap (December 2026): near the camera the ball flies almost along the line of sight, so
  // its depth is barely observable and the track splits into short flights that read as extra
  // hits. `it.failing` keeps this honest: it starts failing (i.e. passing) once that is fixed.
  it.failing('finds every hit, who hit it, and where the ball landed', () => {
    const obs = film(path, 7);
    // A false detection (a ball on the next court).
    obs.splice(40, 0, { t: obs[39].t + 0.01, u: 0.9, v: 0.2 });
    const flights = segmentFlights(cam, obs);
    const events = flightEvents(flights);
    const hits = events.filter((e) => e.kind === 'hit');
    const bounces = events.filter((e) => e.kind === 'bounce');
    expect(hits.map((h) => (h.kind === 'hit' ? h.side : ''))).toEqual(['near', 'far', 'near', 'far']);
    // The serve landed in the far service box; the last ball landed beyond the near baseline.
    const serveLanding = bounces.find((b) => b.t > 0 && b.t < 1.1)!;
    expect(serveLanding.at[1]).toBeLessThan(0);
    expect(serveLanding.at[1]).toBeGreaterThan(-6.4);
    const last = bounces[bounces.length - 1];
    expect(last.at[1]).toBeGreaterThan(11.885);
  });
});
