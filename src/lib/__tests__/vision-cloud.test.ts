import { DEFAULT_FORMAT, Match } from '@/domain/types';
import { useAppStore } from '@/store/useAppStore';

const mockInsert = jest.fn();
const mockSelectJob = jest.fn();
const mockDownload = jest.fn();

jest.mock('@/lib/supabase', () => ({
  requireSupabase: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: () => ({
      insert: (row: unknown) => ({ select: () => ({ single: () => mockInsert(row) }) }),
      select: () => ({ eq: () => ({ maybeSingle: () => mockSelectJob() }) }),
    }),
    storage: { from: () => ({ download: (p: string) => mockDownload(p) }) },
  }),
}));

// eslint-disable-next-line import/first
import { loadBallTrack, rallyWindows, refreshVision, requestVision } from '@/lib/cloud/vision';

const match = (extra: Partial<Match> = {}): Match => ({
  id: 'm1',
  kind: 'singles',
  myName: 'Me',
  opponentName: 'Alex',
  format: DEFAULT_FORMAT,
  firstServer: 'me',
  points: [],
  status: 'finished',
  createdAt: '',
  updatedAt: '',
  video: [{ index: 0, uri: 'file://a', offset: 0, duration: 120, remotePath: 'u1/m1/seg-0.mp4' }],
  comments: [],
  ...extra,
});

const result = {
  version: 1,
  court: null,
  ball: [[1, 0.5, 0.5]],
  bounces: [{ t: 1, img: [0.5, 0.5], court: [0, 3], rallyCall: 'in', marginM: 1, speed: null }],
  hits: [],
  players: [],
  stats: {},
};

beforeEach(() => {
  useAppStore.getState().resetAll();
  jest.clearAllMocks();
});

describe('rallyWindows', () => {
  test('uses scored point times, padded, when most points are timed', () => {
    const m = match({ points: [{ id: 'a', winner: 'me', startT: 10, endT: 20 }, { id: 'b', winner: 'me', startT: 40, endT: 50 }] });
    expect(rallyWindows(m)).toEqual([
      [8, 21],
      [38, 51],
    ]);
  });

  test('falls back to the whole video when timing is sparse', () => {
    expect(rallyWindows(match({ points: [{ id: 'a', winner: 'me' }, { id: 'b', winner: 'me' }] }))).toBeNull();
  });
});

describe('requestVision / refreshVision', () => {
  test('refuses before the video is backed up', async () => {
    await expect(requestVision(match({ video: [{ index: 0, uri: 'x', offset: 0 }] }))).rejects.toThrow('Back up the video first');
    await expect(requestVision(match({ video: [] }))).rejects.toThrow('no video');
  });

  test('queues, follows progress and stores the light result', async () => {
    mockInsert.mockResolvedValue({ data: { id: 'job1' }, error: null });
    await requestVision(match());
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ match_id: 'm1', segments: [{ path: 'u1/m1/seg-0.mp4', offset: 0, duration: 120 }] }));
    expect(useAppStore.getState().vision.m1).toMatchObject({ jobId: 'job1', status: 'queued' });

    mockSelectJob.mockResolvedValue({ data: { id: 'job1', status: 'running', progress: 0.4, message: 'Tracking the ball', result_path: null }, error: null });
    await refreshVision('m1');
    expect(useAppStore.getState().vision.m1).toMatchObject({ status: 'running', progress: 0.4 });

    mockSelectJob.mockResolvedValue({ data: { id: 'job1', status: 'done', progress: 1, message: '1 bounce', result_path: 'u1/m1/vision.json' }, error: null });
    mockDownload.mockResolvedValue({ data: { text: async () => JSON.stringify(result) }, error: null });
    await refreshVision('m1');
    const entry = useAppStore.getState().vision.m1;
    expect(entry.status).toBe('done');
    expect(entry.result?.bounces).toHaveLength(1);
    expect(entry.result?.ball).toEqual([]); // heavy track not persisted…
    expect(await loadBallTrack('m1')).toEqual([[1, 0.5, 0.5]]); // …but available from memory
  });

  test('rejects malformed result files and missing jobs', async () => {
    useAppStore.getState().setVision('m1', { jobId: 'job1', status: 'running' });
    mockSelectJob.mockResolvedValue({ data: { id: 'job1', status: 'done', progress: 1, message: null, result_path: 'p' }, error: null });
    mockDownload.mockResolvedValue({ data: { text: async () => '{"nope":1}' }, error: null });
    await expect(refreshVision('m1')).rejects.toThrow('expected format');
    mockSelectJob.mockResolvedValue({ data: null, error: null });
    await refreshVision('m1');
    expect(useAppStore.getState().vision.m1.status).toBe('error');
  });
});
