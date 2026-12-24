import { CHUNK_BYTES, chunkPath, chunkRanges } from '../video';

describe('chunkRanges', () => {
  test('splits a file into contiguous ranges that cover every byte once', () => {
    const size = CHUNK_BYTES * 2 + 123;
    const ranges = chunkRanges(size);
    expect(ranges).toHaveLength(3);
    expect(ranges[0]).toEqual({ start: 0, end: CHUNK_BYTES });
    expect(ranges[2]).toEqual({ start: CHUNK_BYTES * 2, end: size });
    ranges.slice(1).forEach((r, i) => expect(r.start).toBe(ranges[i].end));
  });

  test('a small file is one chunk; an empty or unknown size is none', () => {
    expect(chunkRanges(10)).toEqual([{ start: 0, end: 10 }]);
    expect(chunkRanges(0)).toEqual([]);
    expect(chunkRanges(Number.NaN)).toEqual([]);
  });

  test('every chunk stays under the 50 MB storage limit', () => {
    expect(CHUNK_BYTES).toBeLessThan(50 * 1024 * 1024);
  });
});

test('chunkPath names parts so they sort in order and pass the worker check', () => {
  expect(chunkPath('u/m/seg-0.mp4', 7)).toBe('u/m/seg-0.mp4.part-007');
  expect(chunkPath('u/m/seg-0.mp4', 12) > chunkPath('u/m/seg-0.mp4', 7)).toBe(true);
});
