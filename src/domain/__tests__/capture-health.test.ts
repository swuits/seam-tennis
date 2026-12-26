import { hasRoomForVideo, healthNotice, hoursLeft, RESERVED_BYTES, shouldDim } from '../capture/health';
import { planCapture } from '../capture/quality';

const CAMERA = [{ width: 1920, height: 1080, maxFps: 240 }, { width: 1280, height: 720, maxFps: 240 }];
const notice = (phone: Parameters<typeof healthNotice>[1]) => healthNotice(planCapture('standard', CAMERA, phone), phone);

test('says nothing when all is well, or when the phone tells us nothing', () => {
  expect(notice({ battery: 0.9, freeBytes: 60e9, thermal: 'fair' })).toBeNull();
  expect(notice({})).toBeNull();
});

test('stops video before the disk is so full that the score could be lost', () => {
  expect(hasRoomForVideo({ freeBytes: RESERVED_BYTES - 1 })).toBe(false);
  expect(hasRoomForVideo({ freeBytes: null })).toBe(true);
  expect(notice({ freeBytes: 1000 })?.text).toMatch(/score is still being saved/);
});

test('warns in time to do something about storage', () => {
  expect(hoursLeft({ quality: 'standard' }, { freeBytes: RESERVED_BYTES + 4.05e9 })).toBeCloseTo(2, 5);
  expect(notice({ freeBytes: RESERVED_BYTES + 5.625e8 })?.text).toBe('Room for about 30 min more video.');
  expect(hoursLeft({ quality: 'standard' }, {})).toBeNull();
});

test('explains heat and battery', () => {
  expect(notice({ thermal: 'critical' })?.level).toBe('warning');
  expect(healthNotice(planCapture('slow120', CAMERA, { thermal: 'serious' }), { thermal: 'serious' })?.text).toBe('Phone is warm, so recording at 60 fps.');
  expect(notice({ battery: 0.18 })?.text).toMatch(/18%/);
  expect(notice({ battery: 0.18, charging: true })).toBeNull();
  expect(notice({ battery: 0.6, lowPowerMode: true })?.text).toMatch(/Saving battery/);
});

test('dims only when the phone needs it', () => {
  expect(shouldDim({ battery: 0.8, thermal: 'nominal' })).toBe(false);
  expect(shouldDim({ battery: 0.8, thermal: 'serious' })).toBe(true);
  expect(shouldDim({ battery: 0.25 })).toBe(true);
  expect(shouldDim({ battery: 0.25, charging: true })).toBe(false);
  expect(shouldDim({ battery: -1 })).toBe(false);
});
