import { createRecordStorage, DAMAGED_PREFIX, KeyValueBackend, LEGACY_KEY, PREFIX, StorageReport } from '@/store/recordStorage';

interface S {
  matches?: Record<string, unknown>;
  sessions?: Record<string, unknown>;
  vision?: Record<string, unknown>;
  settings?: unknown;
  tombstones?: unknown[];
}

class Disk implements KeyValueBackend {
  data = new Map<string, string>();
  writes: string[] = [];
  /** Total characters allowed, like a browser's localStorage. */
  capacity = Infinity;
  broken = false;
  getAllKeys = async () => {
    if (this.broken) throw new Error('disk unreadable');
    return [...this.data.keys()];
  };
  getItem = async (k: string) => this.data.get(k) ?? null;
  multiGet = async (ks: string[]) => ks.map((k) => [k, this.data.get(k) ?? null] as const);
  setItem = async (k: string, v: string) => {
    const others = [...this.data].reduce((n, [key, val]) => n + (key === k ? 0 : val.length), 0);
    if (others + v.length > this.capacity) throw new Error('QuotaExceededError');
    this.writes.push(k);
    this.data.set(k, v);
  };
  multiRemove = async (ks: string[]) => ks.forEach((k) => this.data.delete(k));
}

const open = async (disk: Disk) => {
  const reports: StorageReport[] = [];
  const storage = createRecordStorage<S>(disk, (r) => reports.push(r));
  const loaded = await storage.getItem('');
  return { storage, loaded, reports, save: async (state: S) => storage.setItem('', { state, version: 1 }) };
};
const reload = async (disk: Disk): Promise<S | undefined> => (await open(disk)).loaded?.state;

test('round trip, writing only what changed', async () => {
  const disk = new Disk();
  const a = { id: 'a', n: 1 };
  const b = { id: 'b', n: 1 };
  const { save, loaded } = await open(disk);
  expect(loaded).toBeNull();
  await save({ matches: { a, b }, settings: { x: 1 } });
  disk.writes = [];
  await save({ matches: { a, b: { ...b, n: 2 } }, settings: { x: 1 } });
  expect(disk.writes).toEqual([`${PREFIX}matches:b`]);
  await save({ matches: { b: { ...b, n: 2 } }, settings: { x: 1 } });
  expect(await reload(disk)).toMatchObject({ matches: { b: { n: 2 } }, settings: { x: 1 } });
  expect(disk.data.has(`${PREFIX}matches:a`)).toBe(false);
});

test('one damaged record does not take the others with it, and is set aside', async () => {
  const disk = new Disk();
  await (await open(disk)).save({ matches: { a: { id: 'a' }, b: { id: 'b' } } });
  disk.data.set(`${PREFIX}matches:a`, '{"id":"a","poi');
  const { loaded, reports } = await open(disk);
  expect(Object.keys(loaded?.state.matches ?? {})).toEqual(['b']);
  expect(reports).toEqual([{ damaged: 1 }]);
  expect(disk.data.get(`${DAMAGED_PREFIX}${PREFIX}matches:a`)).toBe('{"id":"a","poi');
});

test('if saved data cannot be read, it is never overwritten', async () => {
  const disk = new Disk();
  await (await open(disk)).save({ matches: { a: { id: 'a' } } });
  disk.broken = true;
  const reports: StorageReport[] = [];
  const storage = createRecordStorage<S>(disk, (r) => reports.push(r));
  await expect(storage.getItem('')).rejects.toThrow('disk unreadable');
  await storage.setItem('', { state: { matches: {} }, version: 1 });
  disk.broken = false;
  expect(reports).toEqual([{ readError: 'disk unreadable' }]);
  expect(await reload(disk)).toMatchObject({ matches: { a: { id: 'a' } } });
});

describe('full storage', () => {
  test('analysis results make way for matches, keeping the rest of the entry', async () => {
    const disk = new Disk();
    disk.capacity = 1000;
    const { save, reports } = await open(disk);
    const vision = { v: { status: 'done', resultPath: 'p', result: 'x'.repeat(700) } };
    await save({ vision });
    await save({ vision, matches: { a: { id: 'a', pad: 'y'.repeat(400) } } });
    expect(reports).toEqual([]);
    expect(await reload(disk)).toMatchObject({ matches: { a: { id: 'a' } }, vision: { v: { status: 'done', resultPath: 'p' } } });
  });

  test('a failure is reported, and saving recovers by itself', async () => {
    const disk = new Disk();
    const { save, reports } = await open(disk);
    disk.capacity = 100;
    const matches = { a: { id: 'a', pad: 'y'.repeat(400) } };
    await save({ matches });
    expect(reports).toEqual([{ writeError: 'QuotaExceededError' }]);
    disk.capacity = Infinity;
    await save({ matches });
    expect(reports[1]).toEqual({ writeError: undefined });
    expect(await reload(disk)).toMatchObject({ matches: { a: { id: 'a' } } });
  });
});

describe('moving from the single blob', () => {
  const blob = (state: S) => JSON.stringify({ state, version: 1 });

  test('everything moves over, then the blob goes', async () => {
    const disk = new Disk();
    disk.data.set(LEGACY_KEY, blob({ matches: { a: { id: 'a' } }, settings: { x: 1 } }));
    const { loaded } = await open(disk);
    expect(loaded?.state).toMatchObject({ matches: { a: { id: 'a' } }, settings: { x: 1 } });
    expect(disk.data.has(LEGACY_KEY)).toBe(false);
    expect(await reload(disk)).toMatchObject({ matches: { a: { id: 'a' } } });
  });

  test('without room for both copies, the blob stays and the app still opens', async () => {
    const disk = new Disk();
    const raw = blob({ matches: { a: { id: 'a', pad: 'y'.repeat(300) } } });
    disk.data.set(LEGACY_KEY, raw);
    disk.capacity = raw.length + 50;
    const { loaded, reports } = await open(disk);
    expect(loaded?.state).toMatchObject({ matches: { a: { id: 'a' } } });
    expect(reports).toEqual([{ writeError: 'QuotaExceededError' }]);
    expect(disk.data.get(LEGACY_KEY)).toBe(raw);
  });

  test('analysis results are dropped if that makes room for the move', async () => {
    const disk = new Disk();
    disk.data.set(LEGACY_KEY, blob({ matches: { a: { id: 'a', pad: 'y'.repeat(300) } }, vision: { a: { status: 'done', result: 'x'.repeat(500) } } }));
    disk.capacity = 1000;
    const { reports } = await open(disk);
    expect(reports).toEqual([]);
    expect(disk.data.has(LEGACY_KEY)).toBe(false);
    expect(await reload(disk)).toMatchObject({ matches: { a: { id: 'a' } }, vision: { a: { status: 'done' } } });
  });

  test('a blob written later by an older app version is merged in, newest first', async () => {
    const disk = new Disk();
    await (await open(disk)).save({ matches: { a: { id: 'a', updatedAt: '5' }, b: { id: 'b', updatedAt: '1' } } });
    disk.data.set(LEGACY_KEY, blob({ matches: { a: { id: 'a', updatedAt: '4' }, b: { id: 'b', updatedAt: '2' } } }));
    expect(await reload(disk)).toMatchObject({ matches: { a: { updatedAt: '5' }, b: { updatedAt: '2' } } });
  });

  test('a damaged blob is left alone', async () => {
    const disk = new Disk();
    disk.data.set(LEGACY_KEY, '{oops');
    const { reports } = await open(disk);
    expect(reports).toEqual([{ damaged: 1 }]);
    expect(disk.data.get(LEGACY_KEY)).toBe('{oops');
  });
});

test('being cut off between any two writes never loses or mixes up a record', async () => {
  const before: S = { matches: { a: { id: 'a', v: 1 }, b: { id: 'b' } }, tombstones: [] };
  const after: S = { matches: { a: { id: 'a', v: 2 } }, tombstones: ['b'] };
  for (let cut = 0; cut < 4; cut++) {
    const disk = new Disk();
    const { save } = await open(disk);
    await save(before);
    let left = cut;
    const guard = <A extends unknown[]>(fn: (...a: A) => Promise<void>) => async (...a: A) => {
      if (left-- <= 0) throw new Error('killed');
      return fn(...a);
    };
    disk.setItem = guard(disk.setItem);
    disk.multiRemove = guard(disk.multiRemove);
    await save(after);
    const state = (await reload(disk)) as S;
    expect(state.matches?.a).toBeDefined();
    // b is gone only once its delete has been recorded, so the delete always reaches the cloud.
    if (!state.matches?.b) expect(state.tombstones).toEqual(['b']);
  }
});
