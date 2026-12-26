/** Crash recovery on phones: lost parts return to the right match, at the right time. */
interface MockFile {
  bytes: Uint8Array;
  createdAt: number;
  modifiedAt: number;
}
const mockFs = new Map<string, MockFile>();

jest.mock('expo-file-system', () => {
  const uriOf = (parts: unknown[]) => parts.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri).replace(/\/$/, '')).join('/');
  class File {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = uriOf(parts);
    }
    get node() {
      return mockFs.get(this.uri);
    }
    get exists() {
      return mockFs.has(this.uri);
    }
    get size() {
      return this.node?.bytes.length ?? 0;
    }
    get creationTime() {
      return this.node?.createdAt ?? null;
    }
    get modificationTime() {
      return this.node?.modifiedAt ?? null;
    }
    create() {
      mockFs.set(this.uri, { bytes: new Uint8Array(), createdAt: Date.now(), modifiedAt: Date.now() });
    }
    async write(text: string) {
      this.node!.bytes = new Uint8Array(Buffer.from(text));
    }
    async text() {
      return Buffer.from(this.node!.bytes).toString();
    }
    delete() {
      mockFs.delete(this.uri);
    }
    async move(target: File) {
      mockFs.set(target.uri, this.node!);
      mockFs.delete(this.uri);
      this.uri = target.uri;
    }
    open() {
      const { bytes } = this.node!;
      return {
        offset: 0,
        async readBytes(n: number) {
          return bytes.slice(this.offset, this.offset + n);
        },
        close() {},
      };
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = uriOf(parts);
    }
    get exists() {
      return [...mockFs.keys()].some((k) => k.startsWith(`${this.uri}/`));
    }
    create() {}
    delete() {}
    list() {
      const names = [...mockFs.keys()].filter((k) => k.startsWith(`${this.uri}/`)).map((k) => k.slice(this.uri.length + 1).split('/'));
      const dirs = new Set(names.filter((n) => n.length > 1).map((n) => n[0]));
      return [...names.filter((n) => n.length === 1).map((n) => new File(this, n[0])), ...[...dirs].map((d) => new Directory(this, d))];
    }
  }
  return { File, Directory, Paths: { document: 'file:///doc', cache: 'file:///cache', availableDiskSpace: 5e9 } };
});

/* eslint-disable import/first */
import { DEFAULT_FORMAT } from '@/domain/types';
import { flushRecording, freeIndex, noteIndex, registerRecording } from '@/lib/video/activeRecordings';
import { recoverRecordings } from '@/lib/video/recovery';
import { beginSegment, freeBytes, lastStoredIndex, pendingOwners, saveSegment } from '@/lib/video/videoStore';
import { useAppStore } from '@/store/useAppStore';
/* eslint-enable import/first */

const T0 = 1_700_000_000_000;
const PLAYABLE = new Uint8Array([0, 0, 0, 8, ...Buffer.from('moov')]);
const CUT_SHORT = new Uint8Array([0, 0, 0, 8, ...Buffer.from('mdat')]);

const put = (uri: string, bytes: Uint8Array, createdAt: number, seconds: number) =>
  mockFs.set(uri, { bytes, createdAt, modifiedAt: createdAt + seconds * 1000 });

const newMatch = () => useAppStore.getState().createMatch({ myName: 'Me', opponentName: 'Alex', format: DEFAULT_FORMAT, firstServer: 'me' }).id;
const video = (id: string) => useAppStore.getState().matches[id].video;

beforeEach(() => {
  mockFs.clear();
  useAppStore.getState().resetAll();
});

test('a part left in the camera cache by a crash returns to its match', async () => {
  const id = newMatch();
  await beginSegment(id, { index: 2, offset: 120.4, startedAt: T0 });
  put('file:///cache/Camera/OTHER.mov', PLAYABLE, T0 - 60_000, 60);
  put('file:///cache/Camera/ABC.mov', PLAYABLE, T0 + 300, 40);
  expect(await recoverRecordings()).toBe(1);
  expect(video(id)).toEqual([{ index: 2, uri: `file:///doc/videos/${id}/seg-2.mov`, offset: 120.4, duration: 40.3 }]);
  expect(mockFs.has('file:///cache/Camera/OTHER.mov')).toBe(true);
  expect(await recoverRecordings()).toBe(0);
  expect(await pendingOwners()).toEqual([]);
});

test('one unreadable part does not cost the others, and is tried again', async () => {
  const id = newMatch();
  await beginSegment(id, { index: 0, offset: 0, startedAt: T0 });
  await beginSegment(id, { index: 1, offset: 60, startedAt: T0 + 60_000 });
  put(`file:///doc/videos/${id}/seg-0.mov`, PLAYABLE, T0, 60);
  put(`file:///doc/videos/${id}/seg-1.mov`, PLAYABLE, T0 + 60_000, 60);
  const bad = mockFs.get(`file:///doc/videos/${id}/seg-1.mov`)!;
  const bytes = bad.bytes;
  bad.bytes = { length: 8, slice: () => { throw new Error('unreadable'); } } as never;
  expect(await recoverRecordings()).toBe(1);
  expect(video(id).map((v) => v.index)).toEqual([0]);
  bad.bytes = bytes;
  expect(await recoverRecordings()).toBe(1);
  expect(video(id).map((v) => v.index)).toEqual([0, 1]);
});

test('video already on the phone is never replaced, and keeps its number', async () => {
  const old = 'file:///doc/videos/m9/seg-2.mov';
  put(old, PLAYABLE, T0, 60);
  expect(await lastStoredIndex('m9')).toBe(2);
  expect(await lastStoredIndex('nothing')).toBe(-1);
  put('file:///cache/Camera/NEW.mov', PLAYABLE, T0 + 90_000, 5);
  const uri = await saveSegment('m9', 2, 'file:///cache/Camera/NEW.mov');
  expect(uri).not.toBe(old);
  expect(mockFs.has(old) && mockFs.has(uri)).toBe(true);
});

test('a part that was filed but never added to the match is added', async () => {
  const id = newMatch();
  await beginSegment(id, { index: 0, offset: 0, startedAt: T0 });
  put(`file:///doc/videos/${id}/seg-0.mov`, PLAYABLE, T0, 60);
  expect(await recoverRecordings()).toBe(1);
  expect(video(id)[0]).toMatchObject({ index: 0, duration: 60 });
});

test('parts the match already has are left as they are', async () => {
  const id = newMatch();
  const seg = { index: 0, uri: 'file:///doc/a.mov', offset: 0.2, duration: 59.8, remotePath: 'u/m/seg-0.mov' };
  useAppStore.getState().addMatchSegment(id, seg);
  await beginSegment(id, { index: 0, offset: 0, startedAt: T0 });
  expect(await recoverRecordings()).toBe(0);
  expect(video(id)).toEqual([seg]);
});

test('a file with no movie index is not added: it would not play', async () => {
  const id = newMatch();
  await beginSegment(id, { index: 0, offset: 0, startedAt: T0 });
  put('file:///cache/Camera/ABC.mp4', CUT_SHORT, T0, 10);
  expect(await recoverRecordings()).toBe(0);
  expect(video(id)).toEqual([]);
});

test('recovery leaves a match alone while it is being recorded, or when it is unknown', async () => {
  const id = newMatch();
  await beginSegment(id, { index: 0, offset: 0, startedAt: T0 });
  await beginSegment('not-loaded', { index: 0, offset: 0, startedAt: T0 });
  put('file:///cache/Camera/ABC.mov', PLAYABLE, T0, 10);
  const release = registerRecording(id, async () => undefined);
  expect(await recoverRecordings()).toBe(0);
  release();
  expect(await recoverRecordings()).toBe(1);
  // Its entry goes once the match is seen to have the video.
  expect(await recoverRecordings()).toBe(0);
  expect(await pendingOwners()).toEqual(['not-loaded']);
});

test('practice sessions are recovered too', async () => {
  const { id } = useAppStore.getState().createSession('Serves', []);
  await beginSegment(id, { index: 0, offset: 3, startedAt: T0 });
  put('file:///cache/Camera/ABC.mov', PLAYABLE, T0, 10);
  expect(await recoverRecordings()).toBe(1);
  expect(useAppStore.getState().sessions[id].video[0].offset).toBe(3);
});

test('flushRecording waits for the save, and gives up on a stuck camera', async () => {
  jest.useFakeTimers();
  expect(await flushRecording('none')).toBe(true);
  const done = registerRecording('ok', () => new Promise((r) => setTimeout(r, 2000)));
  const ok = flushRecording('ok');
  await jest.advanceTimersByTimeAsync(2000);
  expect(await ok).toBe(true);
  done();
  registerRecording('stuck', () => new Promise(() => undefined));
  const stuck = flushRecording('stuck');
  await jest.advanceTimersByTimeAsync(8000);
  expect(await stuck).toBe(false);
  registerRecording('broken', () => Promise.reject(new Error('x')));
  expect(await flushRecording('broken')).toBe(false);
  jest.useRealTimers();
});

test('part numbers are never reused, even before the video reaches the match', () => {
  noteIndex('m', 6);
  expect(freeIndex('m', 3)).toBe(7);
  expect(freeIndex('m', 9)).toBe(9);
  expect(freeIndex('other', 0)).toBe(0);
});

test('reports free space', async () => {
  expect(await freeBytes()).toBe(5e9);
});
