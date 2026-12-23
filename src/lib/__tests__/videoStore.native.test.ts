/**
 * Native segment files: saving waits for the move, and old recordings whose saved path is stale
 * (camera cache path, or an old app container folder) are still found.
 */
const mockFiles = new Set<string>();
const DOC = 'file:///var/mobile/Containers/Data/Application/NEW/Documents/';
const CACHE = 'file:///var/mobile/Containers/Data/Application/NEW/Library/Caches/';

jest.mock('expo-file-system', () => {
  const join = (...parts: unknown[]) =>
    parts
      .map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri))
      .reduce((a, b) => (a.endsWith('/') ? a + b : `${a}/${b}`));
  class Directory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(...parts);
    }
    get exists() {
      return true;
    }
    create() {}
    delete() {}
  }
  class File {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(...parts);
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    async move(target: File) {
      await new Promise((r) => setTimeout(r, 5)); // asynchronous, like the real one
      mockFiles.delete(this.uri);
      mockFiles.add(target.uri);
      this.uri = target.uri;
    }
  }
  return { File, Directory, Paths: { document: DOC, cache: CACHE } };
});

// eslint-disable-next-line import/first
import { localFileFor, resolvePlayable, saveSegment } from '@/lib/video/videoStore';

beforeEach(() => mockFiles.clear());

test('saveSegment waits for the move and returns the new location', async () => {
  const cam = `${CACHE}Camera/ABC.mov`;
  mockFiles.add(cam);
  const uri = await saveSegment('m1', 0, cam);
  expect(uri).toBe(`${DOC}videos/m1/seg-0.mov`);
  expect(mockFiles.has(uri)).toBe(true);
  expect(mockFiles.has(cam)).toBe(false);
});

test('finds a recording whose saved path is the old camera-cache path (pre-0.6.1 bug)', async () => {
  mockFiles.add(`${DOC}videos/m1/seg-2.mov`);
  const seg = { index: 2, uri: 'file:///var/mobile/Containers/Data/Application/OLD/Library/Caches/Camera/XYZ.mov', offset: 0 };
  expect(localFileFor(seg, 'm1')?.uri).toBe(`${DOC}videos/m1/seg-2.mov`);
  expect(await resolvePlayable(seg, 'm1')).toBe(`${DOC}videos/m1/seg-2.mov`);
  expect(localFileFor(seg)).toBeNull(); // without the owner it can't know where to look
});

test('finds a file after iOS moved the app to a new container folder', () => {
  mockFiles.add(`${DOC}videos/s9/seg-0.mp4`);
  const seg = { index: 5, uri: 'file:///var/mobile/Containers/Data/Application/OLD/Documents/videos/s9/seg-0.mp4', offset: 0 };
  expect(localFileFor(seg)?.uri).toBe(`${DOC}videos/s9/seg-0.mp4`);
});

test('a file that is really gone is reported missing; web URLs pass through', async () => {
  expect(localFileFor({ index: 0, uri: `${CACHE}Camera/gone.mov`, offset: 0 }, 'm1')).toBeNull();
  expect(await resolvePlayable({ index: 0, uri: 'https://x/v.mp4', offset: 0 })).toBe('https://x/v.mp4');
});
