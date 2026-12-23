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

const mockBackup = jest.fn();
jest.mock('@/lib/cloud/videoCloud', () => ({ backupVideo: (...a: unknown[]) => mockBackup(...a) }));

// eslint-disable-next-line import/first
import { analyseMatch, applyAutoScoreIfUnscored, loadBallTrack, rallyWindows, refreshVision, requestVision, shouldAutoAnalyse, visionBackgroundPass } from '@/lib/cloud/vision';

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

describe('automatic analysis and scoring', () => {
  const seed = (m: Match) => useAppStore.getState().applyRemote({ matches: [m] });

  // An ace from the near end: serve lands in the far deuce box and is never returned.
  const aceResult = {
    ...result,
    bounces: [{ t: 10.6, img: [0.5, 0.5], court: [-2, -4], rallyCall: 'in', marginM: 1, speed: null }],
    shots: [{ t: 10, side: 'near' }],
    hits: [10, 10.6],
  };

  test('shouldAutoAnalyse only for finished matches with fully saved video', () => {
    const m = match();
    expect(shouldAutoAnalyse(m, undefined, true)).toBe(true);
    expect(shouldAutoAnalyse(m, undefined, false)).toBe(false);
    expect(shouldAutoAnalyse({ ...m, status: 'live' }, undefined, true)).toBe(false);
    expect(shouldAutoAnalyse({ ...m, video: [{ index: 0, uri: 'x', offset: 0 }] }, undefined, true)).toBe(false); // still saving
    expect(shouldAutoAnalyse({ ...m, video: [] }, undefined, true)).toBe(false);
    expect(shouldAutoAnalyse(m, { status: 'done', progress: 1 }, true)).toBe(false);
    expect(shouldAutoAnalyse(m, { status: 'idle', progress: 0 }, true)).toBe(true);
  });

  test('analyseMatch uploads first, then queues', async () => {
    seed(match({ video: [{ index: 0, uri: 'file://a', offset: 0, duration: 60 }] }));
    mockBackup.mockImplementation(async (_k: string, id: string, segs: { index: number; offset: number; duration: number }[], onProgress: (d: number, n: number) => void) => {
      useAppStore.getState().addMatchSegment(id, { ...segs[0], uri: 'file://a', remotePath: 'u1/m1/seg-0.mov' });
      onProgress(1, 1);
      return 1;
    });
    mockInsert.mockResolvedValue({ data: { id: 'job9' }, error: null });
    await analyseMatch('m1');
    expect(mockBackup).toHaveBeenCalled();
    expect(useAppStore.getState().vision.m1).toMatchObject({ status: 'queued', jobId: 'job9' });
  });

  test('upload failures are shown on the match', async () => {
    seed(match({ video: [{ index: 0, uri: 'file://a', offset: 0, duration: 60 }] }));
    mockBackup.mockRejectedValue(new Error('Video part 1 is 63 MB, over the 50 MB upload limit.'));
    await expect(analyseMatch('m1')).rejects.toThrow('63 MB');
    expect(useAppStore.getState().vision.m1).toMatchObject({ status: 'error', message: expect.stringContaining('63 MB') });
  });

  test('the score is filled in automatically for an unscored match', async () => {
    seed(match());
    useAppStore.getState().setVision('m1', { jobId: 'j', status: 'running' });
    mockSelectJob.mockResolvedValue({ data: { id: 'j', status: 'done', progress: 1, message: 'ok', result_path: 'p' }, error: null });
    mockDownload.mockResolvedValue({ data: { text: async () => JSON.stringify(aceResult) }, error: null });
    await refreshVision('m1');
    const pts = useAppStore.getState().matches.m1.points;
    expect(pts).toHaveLength(1);
    expect(pts[0]).toMatchObject({ winner: 'me', outcome: 'ace', auto: { method: 'ace' } });
  });

  test('never overwrites a score you entered', () => {
    seed(match({ points: [{ id: 'mine', winner: 'opp', startT: 9, endT: 12 }] }));
    useAppStore.getState().setVision('m1', { status: 'done', result: aceResult as never });
    expect(applyAutoScoreIfUnscored('m1')).toBe(0);
    expect(useAppStore.getState().matches.m1.points).toEqual([{ id: 'mine', winner: 'opp', startT: 9, endT: 12 }]);
    expect(applyAutoScoreIfUnscored('missing')).toBe(0);
  });

  test('background pass refreshes active jobs and starts one new analysis', async () => {
    seed(match({ id: 'm1' }));
    seed(match({ id: 'm2', createdAt: '2' }));
    useAppStore.getState().setVision('m2', { jobId: 'j2', status: 'running' });
    mockSelectJob.mockResolvedValue({ data: { id: 'j2', status: 'running', progress: 0.5, message: 'Tracking', result_path: null }, error: null });
    mockInsert.mockResolvedValue({ data: { id: 'j1' }, error: null });
    await visionBackgroundPass();
    expect(useAppStore.getState().vision.m2).toMatchObject({ status: 'running', progress: 0.5 });
    expect(useAppStore.getState().vision.m1).toMatchObject({ status: 'queued', jobId: 'j1' });
  });
});

describe('no double analysis', () => {
  test('two simultaneous triggers queue only one job', async () => {
    useAppStore.getState().applyRemote({ matches: [match()] });
    mockInsert.mockResolvedValue({ data: { id: 'only' }, error: null });
    await Promise.all([analyseMatch('m1'), analyseMatch('m1'), visionBackgroundPass()]);
    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().vision.m1).toMatchObject({ status: 'queued', jobId: 'only' });
  });
});
