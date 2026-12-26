import { DEFAULT_FORMAT, Match } from '@/domain/types';
import { useAppStore } from '@/store/useAppStore';

const mockUpload = jest.fn();
const mockStorage = {
  createSignedUploadUrl: jest.fn(async () => ({ data: { signedUrl: 'https://up/seg', token: 'tok' }, error: null })),
  createSignedUrl: jest.fn(async (p: string) => ({ data: { signedUrl: `https://signed/${p}` } })),
  uploadToSignedUrl: mockUpload,
  list: jest.fn(async (..._a: unknown[]) => ({ data: [] as unknown[], error: null })),
};
const mockAuth = {
  getUser: jest.fn(async () => ({ data: { user: { id: 'user-1' } } })),
  getSession: jest.fn(async () => ({ data: { session: { access_token: 'jwt' } } })),
};

jest.mock('@/lib/supabase', () => ({
  isCloudEnabled: true,
  requireSupabase: () => ({ rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'not found' } }), auth: mockAuth, storage: { from: () => mockStorage } }),
  webBaseUrl: () => 'https://seam.test',
}));
jest.mock('@/lib/sync', () => ({ syncNow: jest.fn(async () => ({ pushed: 1, pulled: 0, at: '' })) }));
jest.mock('@/lib/video/videoStore', () => ({
  localFileFor: (seg: { uri: string }) =>
    seg.uri === 'missing' ? null : { uri: seg.uri, size: seg.uri.includes('huge') ? 63 * 1048576 : 5 * 1048576, createUploadTask: (...a: unknown[]) => ({ uploadAsync: () => mockUploadTask(...a) }) },
  deleteOwner: async () => undefined,
  readSegmentBlob: async () => null,
  segmentByteSize: async (seg: { uri: string }) => (seg.uri === 'missing' ? null : 100 * 1048576),
  readSegmentRange: async (_seg: unknown, _o: unknown, start: number, end: number) => new Uint8Array(Math.min(8, end - start)).fill(start % 251),
}));
// Loading the real module takes seconds on a cold cache, which counted against the first test using it.
jest.mock('expo-network', () => ({ NetworkStateType: { CELLULAR: 'CELLULAR' }, getNetworkStateAsync: async () => ({ type: 'WIFI', isConnected: true }) }));

const mockUploadTask = jest.fn(async (..._args: unknown[]) => ({ status: 200, body: '', headers: {} }));
const mockExpoFetch = jest.fn(async (..._args: unknown[]) => ({ ok: true, status: 200 }));
jest.mock('expo/fetch', () => ({ fetch: (...a: unknown[]) => mockExpoFetch(...a) }));

// eslint-disable-next-line import/first
import { backupVideo, chunkCount, createShareLink, findPointsInVideo, signedUrl, streamSegment, tooLargeMessage } from '@/lib/cloud/videoCloud';

const seedMatch = (extra: Partial<Match> = {}): Match => {
  const m = useAppStore.getState().createMatch({ myName: 'Me', opponentName: 'Alex', format: DEFAULT_FORMAT });
  useAppStore.getState().mutateMatch(m.id, (x) => ({ ...x, ...extra }));
  return useAppStore.getState().matches[m.id];
};

beforeEach(() => {
  useAppStore.getState().resetAll();
  jest.clearAllMocks();
});

describe('backupVideo', () => {
  test('uploads only segments not yet backed up, and records the remote path', async () => {
    const m = seedMatch({ video: [{ index: 0, uri: 'file:///a.mp4', offset: 0 }, { index: 1, uri: 'file:///b.mp4', offset: 120 }] });
    useAppStore.getState().mutateMatch(m.id, (x) => ({ ...x, video: x.video.map((v) => (v.index === 1 ? { ...v, remotePath: `user-1/${m.id}/seg-1.mp4` } : v)) }));
    m.video = useAppStore.getState().matches[m.id].video;
    mockStorage.list.mockResolvedValueOnce({ data: [{ name: 'seg-1.mp4', metadata: { size: 100 * 1048576 } }], error: null });
    const progress = jest.fn();
    const n = await backupVideo('match', m.id, m.video, progress);
    expect(n).toBe(1);
    expect(mockUploadTask).toHaveBeenCalledTimes(1);
    expect(mockUploadTask).toHaveBeenCalledWith('https://up/seg', expect.objectContaining({ httpMethod: 'PUT', sessionType: 'background' }));
    expect(progress).toHaveBeenCalledWith(1, 1);
    expect(useAppStore.getState().matches[m.id].video[0].remotePath).toBe(`user-1/${m.id}/seg-0.mp4`);
  });

  test('fails clearly when the file is gone or the upload is rejected', async () => {
    const m = seedMatch();
    await expect(backupVideo('match', m.id, [{ index: 0, uri: 'missing', offset: 0 }])).rejects.toThrow("isn't on this device any more");
    mockUploadTask.mockResolvedValueOnce({ status: 413, body: '', headers: {} });
    await expect(backupVideo('match', m.id, [{ index: 0, uri: 'file:///x.mov', offset: 0 }])).rejects.toThrow('over the 50 MB upload limit');
  });

  test('requires sign-in', async () => {
    mockAuth.getUser.mockResolvedValueOnce({ data: { user: null } } as never);
    await expect(backupVideo('session', 's', [])).rejects.toThrow('Sign in');
  });
});

describe('findPointsInVideo (phones use the server)', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  test('requires backed-up video', async () => {
    const m = seedMatch({ video: [{ index: 0, uri: 'file:///a.mp4', offset: 0 }] });
    await expect(findPointsInVideo(m)).rejects.toThrow('Back up the video first');
  });

  test('applies detected rallies to the points', async () => {
    let m = seedMatch({ video: [{ index: 0, uri: 'file:///a.mp4', offset: 0, remotePath: 'user-1/m/seg-0.mp4' }] });
    useAppStore.getState().addPoint(m.id, { winner: 'me' });
    m = useAppStore.getState().matches[m.id];
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ points: [{ startT: 3, endT: 12, hits: 6, rallyEstimate: 3, confidence: 1, hadFault: false }] }),
    })) as never;
    const res = await findPointsInVideo(m);
    expect(res).toEqual({ detected: 1, applied: 1 });
    expect(useAppStore.getState().matches[m.id].points[0]).toMatchObject({ startT: 3, endT: 12, autoDetected: true });
  });

  test('maps server errors to friendly messages', async () => {
    const m = seedMatch({ video: [{ index: 0, uri: 'x', offset: 0, remotePath: 'p' }] });
    global.fetch = jest.fn(async () => ({ ok: false, status: 401 })) as never;
    await expect(findPointsInVideo(m)).rejects.toThrow('sign in again');
    mockAuth.getSession.mockResolvedValueOnce({ data: { session: null } } as never);
    await expect(findPointsInVideo(m)).rejects.toThrow('Sign in');
  });
});

describe('share links', () => {
  test('creates a token once and reuses it', async () => {
    const m = seedMatch();
    const url = await createShareLink(m);
    expect(url).toMatch(/^https:\/\/seam\.test\/share\/[0-9a-f]{32}$/);
    const again = await createShareLink(useAppStore.getState().matches[m.id]);
    expect(again).toBe(url);
  });

  test('asks for a backup, except when the recording is too big to upload', async () => {
    const video = [{ index: 0, uri: 'file:///a.mp4', offset: 0 }];
    const small = seedMatch({ video });
    await createShareLink(small);
    expect(useAppStore.getState().matches[small.id].cloudCopy).toBe('keep');
    const big = seedMatch({ video });
    await createShareLink(big, { backup: false });
    expect(useAppStore.getState().matches[big.id]).toMatchObject({ shareToken: expect.any(String) });
    expect(useAppStore.getState().matches[big.id].cloudCopy).toBeUndefined();
  });

  test('signed playback URLs', async () => {
    expect(await signedUrl('a/b')).toBe('https://signed/a/b');
  });
});


describe('upload size limit', () => {
  test('a part over 50 MB is refused before uploading, with a clear message', async () => {
    const m = seedMatch();
    await expect(backupVideo('match', m.id, [{ index: 0, uri: 'file:///huge.mov', offset: 0 }])).rejects.toThrow('Video part 1 is 63 MB, over the 50 MB upload limit');
    expect(mockUploadTask).not.toHaveBeenCalled();
  });

  test('a server-side "too large" reply gets the same clear message', async () => {
    const m = seedMatch();
    mockUploadTask.mockResolvedValueOnce({ status: 400, body: '{"statusCode":"413","error":"Payload too large"}', headers: {} });
    await expect(backupVideo('match', m.id, [{ index: 2, uri: 'file:///a.mov', offset: 0 }])).rejects.toThrow('Video part 3');
    expect(tooLargeMessage(0, 52 * 1048576)).toContain('52 MB');
  });
});

describe('streamSegment (videos over 50 MB)', () => {
  const seg = { index: 0, uri: 'file:///huge.mp4', offset: 0, duration: 4000 };

  test('sends every chunk in order, labelled as video, and reports progress', async () => {
    const progress = jest.fn();
    const total = await streamSegment({ ownerId: 'm1', seg, base: 'user-1/m1/seg-0.mp4', from: 0, onChunk: progress });
    expect(total).toBe(3); // 100 MB in 45 MB chunks
    expect(mockStorage.createSignedUploadUrl.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      'user-1/m1/seg-0.mp4.part-000',
      'user-1/m1/seg-0.mp4.part-001',
      'user-1/m1/seg-0.mp4.part-002',
    ]);
    expect((mockExpoFetch.mock.calls[0][1] as { headers: Record<string, string> }).headers['content-type']).toBe('video/mp4');
    expect(progress).toHaveBeenLastCalledWith(3, 3);
    expect(await chunkCount(seg, 'm1')).toBe(3);
  });

  test('resumes from a given chunk', async () => {
    await streamSegment({ ownerId: 'm1', seg, base: 'b/m/seg-0.mp4', from: 2, onChunk: jest.fn() });
    expect(mockStorage.createSignedUploadUrl).toHaveBeenCalledTimes(1);
  });

  test('pauses while the worker is behind, and stops if the job has ended', async () => {
    jest.useFakeTimers();
    mockStorage.list.mockResolvedValue({ data: Array.from({ length: 6 }, (_, k) => ({ name: `seg-${k}.mp4.part-000` })), error: null });
    const waiting = jest.fn();
    let cancelled = false;
    const run = streamSegment({ ownerId: 'm1', seg, base: 'b/m/seg-0.mp4', from: 0, onChunk: jest.fn(), onWaiting: waiting, isCancelled: async () => cancelled });
    const settled = run.catch((e: Error) => e);
    await jest.advanceTimersByTimeAsync(5000);
    expect(waiting).toHaveBeenCalled();
    expect(mockStorage.createSignedUploadUrl).not.toHaveBeenCalled();
    cancelled = true;
    await jest.advanceTimersByTimeAsync(5000);
    expect(await settled).toEqual(expect.objectContaining({ message: expect.stringContaining('stopped') }));
    jest.useRealTimers();
    mockStorage.list.mockResolvedValue({ data: [], error: null });
  });

  test('a dropped connection is retried without losing its place', async () => {
    jest.useFakeTimers();
    mockExpoFetch.mockRejectedValueOnce(new Error('The network connection was lost.')).mockResolvedValueOnce({ ok: false, status: 503 });
    const progress = jest.fn();
    const run = streamSegment({ ownerId: 'm1', seg, base: 'b/m/seg-0.mp4', from: 0, onChunk: progress });
    await jest.advanceTimersByTimeAsync(10_000);
    expect(await run).toBe(3);
    expect(progress.mock.calls.map((c) => c[0])).toEqual([1, 2, 3]);
    jest.useRealTimers();
  });

  test('gives up after about five minutes of failures', async () => {
    jest.useFakeTimers();
    mockExpoFetch.mockRejectedValue(new Error('lost'));
    const settled = streamSegment({ ownerId: 'm1', seg, base: 'b/m/seg-0.mp4', from: 0, onChunk: jest.fn() }).catch((e: Error) => e);
    await jest.advanceTimersByTimeAsync(400_000);
    expect(await settled).toEqual(expect.objectContaining({ message: 'lost' }));
    mockExpoFetch.mockResolvedValue({ ok: true, status: 200 });
    jest.useRealTimers();
  });

  test('a missing video is a clear error', async () => {
    await expect(streamSegment({ ownerId: 'm1', seg: { ...seg, uri: 'missing' }, base: 'b', from: 0, onChunk: jest.fn() })).rejects.toThrow("isn't on this device");
  });
});
