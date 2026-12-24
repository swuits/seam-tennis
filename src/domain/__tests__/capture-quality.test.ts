import { ExposureSetting, Light, LightMeter, nextExposure, readLight } from '../capture/exposure';
import { availableQualities, bytesPerHour, MAX_PART_BYTES, planCapture, QUALITY, QUALITY_ORDER } from '../capture/quality';

/** What a recent iPhone's main camera reports. */
const IPHONE = [
  { width: 1280, height: 720, maxFps: 240 },
  { width: 1920, height: 1080, maxFps: 240 },
  { width: 3840, height: 2160, maxFps: 60 },
];
const OLD = [
  { width: 1280, height: 720, maxFps: 60 },
  { width: 1920, height: 1080, maxFps: 30 },
];

describe('planCapture', () => {
  test('gives the player what they chose when the phone is fine', () => {
    QUALITY_ORDER.forEach((q) => {
      const plan = planCapture(q, IPHONE, { battery: 0.8, thermal: 'fair', freeBytes: 50e9 });
      expect(plan).toMatchObject({ quality: q, fps: QUALITY[q].fps });
      expect(plan.reason).toBeUndefined();
    });
  });

  test('every part fits the 50 MB upload limit, sound included', () => {
    const SOUND_BPS = 128_000;
    QUALITY_ORDER.forEach((q) => {
      const plan = planCapture(q, IPHONE);
      expect(((plan.bitrate + SOUND_BPS) / 8) * plan.partSeconds).toBeLessThan(MAX_PART_BYTES);
      expect(plan.partSeconds).toBeGreaterThanOrEqual(30);
      expect(plan.partSeconds).toBeLessThanOrEqual(60);
    });
  });

  test('steps down with heat, and says why', () => {
    expect(planCapture('slow240', IPHONE, { thermal: 'serious' })).toMatchObject({ quality: 'standard', reason: 'heat' });
    expect(planCapture('slow240', IPHONE, { thermal: 'critical' })).toMatchObject({ quality: 'saver', reason: 'heat' });
    expect(planCapture('saver', IPHONE, { thermal: 'critical' }).reason).toBeUndefined();
  });

  test('saves battery unless the phone is charging', () => {
    expect(planCapture('sharp', IPHONE, { battery: 0.1 })).toMatchObject({ quality: 'saver', reason: 'battery' });
    expect(planCapture('sharp', IPHONE, { battery: 0.1, charging: true }).quality).toBe('sharp');
    expect(planCapture('sharp', IPHONE, { lowPowerMode: true }).reason).toBe('battery');
    expect(planCapture('sharp', IPHONE, { battery: -1 }).quality).toBe('sharp');
  });

  test('saves space when storage runs low', () => {
    expect(planCapture('sharp', IPHONE, { freeBytes: 1e9 })).toMatchObject({ quality: 'saver', reason: 'storage' });
  });

  test('only offers what the camera can do', () => {
    expect(availableQualities(IPHONE)).toEqual(QUALITY_ORDER);
    expect(availableQualities(OLD)).toEqual(['saver', 'standard']);
    expect(availableQualities(null)).toEqual(['saver']);
    expect(planCapture('slow120', OLD)).toMatchObject({ quality: 'standard', reason: 'camera' });
    expect(planCapture('slow120', null)).toMatchObject({ quality: 'saver', reason: 'camera' });
  });

  test('sizes per hour are as advertised', () => {
    expect(Math.round(bytesPerHour('standard') / 1e8) / 10).toBe(2);
  });
});

/** A camera pointed at a scene that needs `light` ISO-seconds; returns what its meter would read. */
const CAMERA = { minISO: 50, maxISO: 3200, minDuration: 1 / 50_000 };
const meter = (light: number, s: ExposureSetting): LightMeter => ({ ...CAMERA, ...s, offset: Math.log2((s.iso * s.duration) / light) });
const settle = (light: number, start: ExposureSetting, fps = 60, steps = 40) => {
  let s = start;
  let mode: Light | undefined;
  const path = [s];
  for (let i = 0; i < steps; i++) {
    const m = meter(light, s);
    mode = readLight(m, mode);
    const next = nextExposure(m, { fps, light: mode });
    if (!next) break;
    s = next;
    path.push(s);
  }
  return { ...s, mode, path, stops: Math.log2((s.iso * s.duration) / light) };
};

const HARSH_SUN = 50 / 4000;
const CLOUDY = 100 / 1000;
const INDOOR = 400 / 120;
const DIM_CLUB = 2400 / 60;
const AUTO: ExposureSetting = { iso: 100, duration: 1 / 60 };

describe('exposure', () => {
  test('harsh sun: a very fast shutter at the lowest ISO, slightly darker than automatic', () => {
    const s = settle(HARSH_SUN, AUTO);
    expect(s.mode).toBe('daylight');
    expect(s.duration).toBeLessThan(1 / 2000);
    expect(s.iso).toBeCloseTo(50);
    expect(s.stops).toBeGreaterThan(-0.7);
    expect(s.stops).toBeLessThan(-0.15);
  });

  test('cloud: still freezes the ball', () => {
    const s = settle(CLOUDY, AUTO);
    expect(s.duration).toBeCloseTo(1 / 1000, 5);
    expect(Math.abs(s.stops + 0.4)).toBeLessThan(0.21);
  });

  test('indoors: flicker-free shutter, brightness made up with ISO', () => {
    const s = settle(INDOOR, { iso: 200, duration: 1 / 60 });
    expect(s.mode).toBe('lamps');
    expect(s.duration).toBeCloseTo(1 / 120, 5);
    expect(Math.abs(s.stops)).toBeLessThan(0.21);
    const fifty = nextExposure(meter(INDOOR, { iso: 200, duration: 1 / 60 }), { fps: 60, mainsHz: 50, light: 'lamps', first: true });
    expect(fifty?.duration).toBeCloseTo(1 / 100, 5);
  });

  test('a dim club: slows the shutter rather than filming in the dark, never past one frame', () => {
    const s = settle(DIM_CLUB, { iso: 1000, duration: 1 / 60 });
    expect(s.duration).toBeCloseTo(1 / 60, 5);
    expect(Math.abs(s.stops)).toBeLessThan(0.21);
    expect(settle(DIM_CLUB, { iso: 1000, duration: 1 / 240 }, 240).duration).toBeLessThanOrEqual(1 / 240);
  });

  test('settles, then leaves the picture alone', () => {
    [HARSH_SUN, CLOUDY, INDOOR, DIM_CLUB].forEach((light) => {
      const s = settle(light, AUTO);
      expect(s.path.length).toBeLessThan(15);
      expect(nextExposure(meter(light, s), { fps: 60, light: s.mode! })).toBeNull();
    });
  });

  test('moves in small steps when a cloud passes', () => {
    const sun = settle(HARSH_SUN * 2, AUTO);
    const { path } = settle(HARSH_SUN * 8, sun);
    path.slice(1).forEach((s, i) => {
      const change = Math.abs(Math.log2((s.iso * s.duration) / (path[i].iso * path[i].duration)));
      expect(change).toBeLessThanOrEqual(0.71);
    });
  });

  test('dusk does not flip back and forth between modes', () => {
    const border = (8 * 50) / 1000;
    const at = (x: number) => meter(border * x, { iso: 100, duration: 1 / 250 });
    expect(readLight(at(1.2), 'daylight')).toBe('daylight');
    expect(readLight(at(0.8), 'lamps')).toBe('lamps');
    expect(readLight(at(1.6), 'daylight')).toBe('lamps');
    expect(readLight(at(0.6), 'lamps')).toBe('daylight');
  });

  test('ignores a camera that reports nothing', () => {
    expect(nextExposure({ iso: 0, duration: 0, offset: 0, minISO: 0, maxISO: 0, minDuration: 0 }, { fps: 60, light: 'lamps' })).toBeNull();
  });
});
