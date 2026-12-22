import { DEFAULT_FORMAT, Match } from '@/domain/types';
import { useAppStore } from '@/store/useAppStore';

const mockUpload = jest.fn();
const mockStorage = {
  createSignedUploadUrl: jest.fn(async () => ({ data: { signedUrl: 'https://up/seg', token: 'tok' }, error: null })),
  createSignedUrl: jest.fn(async (p: string) => ({ data: { signedUrl: `https://signed/${p}` } })),
  uploadToSignedUrl: mockUpload,
};
const mockAuth = {
  getUser: jest.fn(async () => ({ data: { user: { id: 'user-1' } } })),
  getSession: jest.fn(async () => ({ data: { session: { access_token: 'jwt' } } })),
};

jest.mock('@/lib/supabase', () => ({
  isCloudEnabled: true,
  requireSupabase: () => ({ auth: mockAuth, storage: { from: () => mockStorage } }),
  webBaseUrl: () => 'https://seam.test',
}));
jest.mock('@/lib/sync', () => ({ syncNow: jest.fn(async () => ({ pushed: 1, pulled: 0, at: '' })) }));
jest.mock('@/lib/video/videoStore', () => ({
  localFileFor: (seg: { uri: string }) => (seg.uri === 'missing' ? null : { uri: seg.uri }),
  readSegmentBlob: async () => null,
}));
const mockExpoFetch = jest.fn(async (..._args: unknown[]) => ({ ok: true, status: 200 }));
jest.mock('expo/fetch', () => ({ fetch: (...a: unknown[]) => mockExpoFetch(...a) }));

// eslint-disable-next-line import/first
import { backupVideo, createShareLink, findPointsInVideo, signedUrl } from '@/lib/cloud/videoCloud';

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
    const m = seedMatch({ video: [{ index: 0, uri: 'file:///a.mp4', offset: 0 }, { index: 1, uri: 'file:///b.mp4', offset: 120, remotePath: 'done' }] });
    const progress = jest.fn();
    const n = await backupVideo('match', m.id, m.video, progress);
    expect(n).toBe(1);
    expect(mockExpoFetch).toHaveBeenCalledWith('https://up/seg', expect.objectContaining({ method: 'PUT' }));
    expect(progress).toHaveBeenCalledWith(1, 1);
    expect(useAppStore.getState().matches[m.id].video[0].remotePath).toBe(`user-1/${m.id}/seg-0.mp4`);
  });

  test('fails clearly when the file is gone or the upload is rejected', async () => {
    const m = seedMatch();
    await expect(backupVideo('match', m.id, [{ index: 0, uri: 'missing', offset: 0 }])).rejects.toThrow('missing on this device');
    mockExpoFetch.mockResolvedValueOnce({ ok: false, status: 413 });
    await expect(backupVideo('match', m.id, [{ index: 0, uri: 'file:///x.mov', offset: 0 }])).rejects.toThrow('413');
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

  test('signed playback URLs', async () => {
    expect(await signedUrl('a/b')).toBe('https://signed/a/b');
  });
});
