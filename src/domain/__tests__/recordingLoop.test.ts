import { LoopDriver, LoopStatus, RecordedPart, RecordingLoop, retryDelay } from '../capture/recordingLoop';

const PART_MS = 60_000;

/** A camera whose parts last a minute, and that can be made to fail or go away. */
function fakeCamera() {
  let finish: ((v: string) => void) | null = null;
  let interrupt: ((e: Error) => void) | null = null;
  const cam = {
    available: true,
    failNext: 0,
    saveMs: 0,
    saveFails: false,
    started: [] as { index: number; at: number }[],
    saved: [] as RecordedPart<string>[],
    interrupt: (msg = 'Interrupted') => interrupt?.(new Error(msg)),
    driver: {} as LoopDriver<string>,
  };
  cam.driver = {
    canRecord: () => cam.available,
    record: (index) => {
      cam.started.push({ index, at: Date.now() });
      if (cam.failNext > 0) {
        cam.failNext -= 1;
        return Promise.reject(new Error('Camera busy'));
      }
      return new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => resolve(`part-${index}`), PART_MS);
        finish = (v) => {
          clearTimeout(timer);
          resolve(v);
        };
        interrupt = (e) => {
          clearTimeout(timer);
          reject(e);
        };
      });
    },
    stop: () => finish?.('stopped'),
    save: async (part) => {
      await new Promise((r) => setTimeout(r, cam.saveMs));
      if (cam.saveFails) throw new Error('Disk full');
      cam.saved.push(part);
    },
  };
  return cam;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const run = (ms: number) => jest.advanceTimersByTimeAsync(ms);

test('records parts back to back without waiting for the previous save', async () => {
  const cam = fakeCamera();
  cam.saveMs = 5000;
  const loop = new RecordingLoop(cam.driver, 3);
  loop.start();
  await run(PART_MS * 2 + 10);
  expect(cam.started.map((s) => s.index)).toEqual([3, 4, 5]);
  expect(cam.started[1].at - cam.started[0].at).toBe(PART_MS);
});

test('a phone call mid-match does not end the recording', async () => {
  const cam = fakeCamera();
  const problems: string[] = [];
  const loop = new RecordingLoop(cam.driver, 0, { onProblem: (m) => problems.push(m) });
  loop.start();
  await run(10_000);
  cam.interrupt();
  await run(1000);
  expect(loop.status).toBe('recording');
  expect(cam.started.map((s) => s.index)).toEqual([0, 1]);
  expect(problems).toEqual(['Interrupted']);
});

test('keeps retrying, more slowly each time, and recovers', async () => {
  const cam = fakeCamera();
  cam.failNext = 5;
  const loop = new RecordingLoop(cam.driver, 0);
  loop.start();
  await run(0);
  expect(loop.status).toBe('retrying');
  await run(20_000);
  const gaps = cam.started.slice(1).map((s, i) => s.at - cam.started[i].at);
  expect(gaps).toEqual([500, 1000, 2000, 4000, 8000]);
  expect(loop.status).toBe('recording');
  expect(retryDelay(20)).toBe(8000);
});

test('waits quietly in the background and resumes at once when woken', async () => {
  const cam = fakeCamera();
  const problems: string[] = [];
  const loop = new RecordingLoop(cam.driver, 0, { onProblem: (m) => problems.push(m) });
  loop.start();
  await run(5000);
  cam.available = false;
  cam.interrupt();
  await run(60_000);
  expect(loop.status).toBe('waiting');
  expect(cam.started).toHaveLength(1);
  cam.available = true;
  loop.wake();
  await run(0);
  expect(cam.started).toHaveLength(2);
  expect(problems).toEqual([]);
});

test('stop waits for the last part to be saved', async () => {
  const cam = fakeCamera();
  cam.saveMs = 3000;
  const loop = new RecordingLoop(cam.driver, 0);
  loop.start();
  await run(20_000);
  let stopped = false;
  void loop.stop().then(() => (stopped = true));
  await run(2900);
  expect(stopped).toBe(false);
  await run(200);
  expect(stopped).toBe(true);
  expect(cam.saved.map((p) => p.data)).toEqual(['stopped']);
  expect(cam.saved[0].endedAt - cam.saved[0].startedAt).toBe(20_000);
  expect(loop.status).toBe('idle');
});

test('stop works while waiting to retry', async () => {
  const cam = fakeCamera();
  cam.failNext = 99;
  const loop = new RecordingLoop(cam.driver, 0);
  loop.start();
  await run(3600);
  const before = cam.started.length;
  await loop.stop();
  await run(30_000);
  expect(cam.started).toHaveLength(before);
});

test('pausing and resuming quickly carries on with a new part', async () => {
  const cam = fakeCamera();
  const loop = new RecordingLoop(cam.driver, 0);
  loop.start();
  await run(5000);
  void loop.stop();
  loop.start();
  await run(100);
  expect(cam.started.map((s) => s.index)).toEqual([0, 1]);
  expect(loop.status).toBe('recording');
});

test('a part that ends instantly counts as a failure, so it cannot spin', async () => {
  let calls = 0;
  const loop = new RecordingLoop<string>(
    { canRecord: () => true, stop: () => undefined, save: async () => undefined, record: async () => (calls++, 'empty') },
    0,
  );
  loop.start();
  await run(3000);
  expect(calls).toBeLessThanOrEqual(3);
  await loop.stop();
});

test('a failed save is reported and recording continues', async () => {
  const cam = fakeCamera();
  cam.saveFails = true;
  const problems: string[] = [];
  const statuses: LoopStatus[] = [];
  const loop = new RecordingLoop(cam.driver, 0, { onProblem: (m) => problems.push(m), onStatus: (s) => statuses.push(s) });
  loop.start();
  await run(PART_MS + 10);
  expect(problems).toEqual(['Disk full']);
  expect(statuses).toEqual(['recording']);
});

test('reserveFrom never goes backwards', async () => {
  const cam = fakeCamera();
  const loop = new RecordingLoop(cam.driver, 2);
  loop.reserveFrom(7);
  loop.reserveFrom(1);
  loop.start();
  await run(0);
  expect(cam.started[0].index).toBe(7);
});

test('a stop the camera ignored (still starting) is asked again', async () => {
  let stops = 0;
  let finish: (v: string) => void = () => undefined;
  const loop = new RecordingLoop<string>(
    { canRecord: () => true, save: async () => undefined, record: () => new Promise((r) => (finish = r)), stop: () => (++stops >= 2 ? finish('ok') : undefined) },
    0,
  );
  loop.start();
  let stopped = false;
  void loop.stop().then(() => (stopped = true));
  await run(600);
  expect(stopped).toBe(true);
});
