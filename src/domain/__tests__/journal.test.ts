import { hasMovieIndex, parseJournal, recordingFor, recoveredSegment } from '../capture/journal';

const entry = { index: 4, offset: 240.5, startedAt: 1_000_000 };

/** A fake movie file: each box is a 4-byte size, a 4-byte type, and padding. */
const movie = (...boxes: [string, number][]): Uint8Array => {
  const out = new Uint8Array(boxes.reduce((n, [, size]) => n + size, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  boxes.forEach(([type, size]) => {
    view.setUint32(at, size);
    [...type].forEach((c, i) => (out[at + 4 + i] = c.charCodeAt(0)));
    at += size;
  });
  return out;
};
const check = (bytes: Uint8Array, size = bytes.length) => hasMovieIndex(size, async (start, n) => bytes.slice(start, start + n));

test('reads a journal entry, and ignores damaged ones', () => {
  expect(parseJournal(JSON.stringify(entry))).toEqual(entry);
  expect(parseJournal('{"index":4,"offs')).toBeNull();
  expect(parseJournal('{"index":-1,"offset":0,"startedAt":1}')).toBeNull();
});

test('finds the camera file that belongs to an entry', () => {
  const files = [
    { name: 'previous', at: 940_000 },
    { name: 'this', at: 1_000_350 },
    { name: 'next', at: 1_060_400 },
    { name: 'unknown', at: null },
  ];
  const find = (startedAt: number, others: number[] = []) => {
    const mine = { ...entry, startedAt };
    return recordingFor(mine, [mine, ...others.map((at, i) => ({ ...entry, index: 10 + i, startedAt: at }))], files, (f) => f.at)?.name;
  };
  expect(find(1_000_000)).toBe('this');
  expect(find(5_000_000)).toBeUndefined();
  // Two failed starts just before: the file belongs to the attempt that made it.
  expect(find(999_000, [999_500, 1_000_000])).toBeUndefined();
  expect(find(1_000_000, [999_000, 999_500])).toBe('this');
  // A file system that keeps whole seconds.
  expect(find(1_000_900)).toBe('this');
});

test('a recovered part keeps its place, with a sane duration', () => {
  expect(recoveredSegment(entry, 'file://a', 1_032_000)).toEqual({ index: 4, uri: 'file://a', offset: 240.5, duration: 32 });
  expect(recoveredSegment(entry, 'file://a', 9_999_999_999).duration).toBe(61);
  expect(recoveredSegment(entry, 'file://a', 0).duration).toBeUndefined();
});

test('only files with a movie index count as playable', async () => {
  expect(await check(movie(['ftyp', 20], ['wide', 8], ['moov', 200], ['mdat', 900]))).toBe(true);
  expect(await check(movie(['ftyp', 24], ['mdat', 5000], ['moov', 300]))).toBe(true);
  expect(await check(movie(['ftyp', 24], ['mdat', 5000]))).toBe(false);
  expect(await check(new Uint8Array(64))).toBe(false);
  expect(await check(new Uint8Array(0))).toBe(false);
});

test('follows 64-bit box sizes', async () => {
  const bytes = movie(['mdat', 40], ['moov', 16]);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 1);
  view.setUint32(8, 0);
  view.setUint32(12, 40);
  expect(await check(bytes)).toBe(true);
});
