/** Every call must be harmless when the native module is missing or the camera refuses. */
const mockNative = {
  thermalState: jest.fn(() => 'fair'),
  formats: jest.fn((): unknown[] => [{ width: 1280, height: 720, maxFps: 240 }]),
  configure: jest.fn(async () => undefined),
  meter: jest.fn((): unknown => null),
  setExposure: jest.fn(async () => undefined),
  resetExposure: jest.fn(async () => undefined),
  greyPicture: jest.fn(async () => ({ width: 2, height: 1, data: Buffer.from([7, 200]).toString('base64') })),
  addListener: jest.fn((_event: string, _cb: (e: unknown) => void) => ({ remove: jest.fn() })),
};
let mockPresent = true;
jest.mock('expo', () => ({ requireOptionalNativeModule: () => (mockPresent ? mockNative : null) }));

type Control = typeof import('@/lib/video/cameraControl');
const load = (present: boolean): Control => {
  mockPresent = present;
  let mod: Control;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('@/lib/video/cameraControl');
  });
  return mod!;
};
const FORMAT = { width: 1280, height: 720, fps: 60 };

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

test('without the module, everything is a quiet no-op', async () => {
  const c = load(false);
  expect(c.cameraFormats('lens')).toBeNull();
  expect(await c.setFormat('lens', FORMAT)).toBe(false);
  expect(c.thermalState()).toBeNull();
  expect(await c.greyPicture('file://x')).toBeNull();
  c.onThermalState(jest.fn())();
  c.onInterruption(jest.fn())();
  c.startExposureControl('lens', () => 60)();
});

test('reports whether the camera took the format', async () => {
  const c = load(true);
  expect(c.cameraFormats('lens')).toHaveLength(1);
  expect(await c.setFormat('lens', FORMAT)).toBe(true);
  expect(mockNative.configure).toHaveBeenCalledWith('lens', 1280, 720, 60);
  mockNative.configure.mockRejectedValueOnce(new Error('no such format'));
  expect(await c.setFormat('lens', FORMAT)).toBe(false);
  mockNative.formats.mockReturnValueOnce([]);
  expect(c.cameraFormats('lens')).toBeNull();
  mockNative.formats.mockImplementationOnce(() => {
    throw new Error('x');
  });
  expect(c.cameraFormats('lens')).toBeNull();
});

test('turns a photo into grey pixels', async () => {
  const grey = await load(true).greyPicture('file://x');
  expect([...grey!.data]).toEqual([7, 200]);
});

test('passes on heat and interruptions', () => {
  const c = load(true);
  const heat = jest.fn(), stop = jest.fn();
  c.onThermalState(heat);
  c.onInterruption(stop);
  mockNative.addListener.mock.calls[0][1]({ state: 'serious' });
  mockNative.addListener.mock.calls[1][1]({ active: true, reason: 'call' });
  expect(heat).toHaveBeenCalledWith('serious');
  expect(stop).toHaveBeenCalledWith(true, 'call');
});

const DARK = { iso: 200, duration: 1 / 60, offset: -2, minISO: 50, maxISO: 3200, minDuration: 1 / 50000 };

test('adjusts exposure while recording, and gives it back afterwards', async () => {
  const c = load(true);
  mockNative.meter.mockReturnValue(DARK);
  const stop = c.startExposureControl('lens', () => 60);
  await jest.advanceTimersByTimeAsync(2000);
  expect(mockNative.setExposure).toHaveBeenCalledTimes(1);
  stop();
  expect(mockNative.resetExposure).toHaveBeenCalledWith('lens');
  await jest.advanceTimersByTimeAsync(10_000);
  expect(mockNative.setExposure).toHaveBeenCalledTimes(1);
});

test('hands exposure back to the phone if the camera refuses', async () => {
  const c = load(true);
  mockNative.meter.mockReturnValue(DARK);
  mockNative.setExposure.mockRejectedValueOnce(new Error('busy'));
  c.startExposureControl('lens', () => 60);
  await jest.advanceTimersByTimeAsync(10_000);
  expect(mockNative.setExposure).toHaveBeenCalledTimes(1);
  expect(mockNative.resetExposure).toHaveBeenCalledTimes(1);
});
