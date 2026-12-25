import { DEFAULT_FORMAT, Match } from '@/domain/types';
import { cancelCoachCopy, coachCopySize, makeCoachCopy, needsCoachCopy, useCoachCopy } from '../coachCopy';
import { useAppStore } from '@/store/useAppStore';

const MB = 1024 * 1024;
const mockSizes: Record<string, number | null> = {};
const mockUpload = jest.fn();
const mockRoom = jest.fn();
const mockRender = jest.fn();
const mockDiscard = jest.fn();
const mockGate = jest.fn();
const mockSync = jest.fn();
jest.mock('@/lib/supabase', () => ({ requireSupabase: () => ({}), webBaseUrl: () => 'https://seam.test', isCloudEnabled: true }));
jest.mock('@/lib/video/videoStore', () => ({ segmentByteSize: async (s: { uri: string }) => mockSizes[s.uri] ?? null, resolvePlayable: async (s: { uri: string }) => s.uri }));
jest.mock('@/lib/network', () => ({ uploadGate: () => mockGate() }));
jest.mock('@/lib/sync', () => ({ syncNow: () => mockSync() }));
jest.mock('@/lib/cloud/videoCloud', () => ({ MAX_UPLOAD_BYTES: 50 * 1024 * 1024, userId: async () => 'u1', ensureRoom: (...a: unknown[]) => mockRoom(...a), signedUrl: async () => null }));
jest.mock('@/features/export/renderer', () => ({ isExportSupported: () => true, renderVideo: (...a: unknown[]) => mockRender(...a) }));
jest.mock('../uploadVideo', () => ({ uploadVideo: (...a: unknown[]) => mockUpload(...a), discardVideo: (...a: unknown[]) => mockDiscard(...a) }));

const match = (extra: Partial<Match> = {}): Match => ({
  id: 'm1', kind: 'singles', myName: 'Me', opponentName: 'Alex', format: DEFAULT_FORMAT, firstServer: 'me', status: 'finished', createdAt: '', updatedAt: '', comments: [],
  points: [{ id: 'a', winner: 'me', startT: 10, endT: 15 }, { id: 'b', winner: 'opp', startT: 90, endT: 95 }],
  video: [{ index: 0, uri: 'file:///big.mp4', offset: 0, duration: 7200 }],
  ...extra,
});
const saved = () => useAppStore.getState().matches.m1.coachCopy;

beforeEach(() => {
  jest.clearAllMocks();
  [mockUpload, mockRoom, mockRender, mockSync].forEach((m) => m.mockReset().mockResolvedValue(undefined));
  mockRender.mockImplementation(async (_p, _s, o) => {
    o.onProgress(1);
    return { uri: 'file:///tmp.mp4', bytes: 1000 };
  });
  mockGate.mockReset().mockResolvedValue('ok');
  mockSizes['file:///big.mp4'] = 2000 * MB;
  useAppStore.getState().applyRemote({ matches: [match()] });
  useAppStore.getState().mutateMatch('m1', () => match());
});

test('only a recording with a part over the upload limit needs a small copy', async () => {
  expect(await needsCoachCopy(match())).toBe(true);
  mockSizes['file:///big.mp4'] = 19 * MB;
  expect(await needsCoachCopy(match())).toBe(false);
  mockSizes['file:///big.mp4'] = 2000 * MB;
  expect(await needsCoachCopy(match({ video: [{ index: 0, uri: 'file:///big.mp4', offset: 0, remotePath: 'u1/m1/seg-0.mp4' }] }))).toBe(false);
});

test('makes each part, uploads it into the match folder, then records it and syncs', async () => {
  await makeCoachCopy(match());
  expect(mockUpload.mock.calls.map((c) => c[0])).toEqual(['u1/m1/coach-0.mp4', 'u1/m1/coach-1.mp4']);
  expect(saved()).toEqual([{ offset: 9, duration: 7.5 }, { offset: 89, duration: 7.5 }]);
  expect(mockDiscard).toHaveBeenCalledTimes(2);
  expect(mockSync).toHaveBeenCalled();
  expect(useCoachCopy.getState()).toMatchObject({ matchId: 'm1', status: 'done' });
});

test('checks for room before doing any work', async () => {
  mockRoom.mockRejectedValue(new Error('Cloud video is full'));
  await makeCoachCopy(match());
  expect(mockRender).not.toHaveBeenCalled();
  expect(mockRoom).toHaveBeenCalledWith(coachCopySize(match()), 'm1');
  expect(useCoachCopy.getState()).toMatchObject({ status: 'error', message: 'Cloud video is full' });
});

test('waits for Wi-Fi unless mobile data is allowed', async () => {
  mockGate.mockResolvedValue('wifi');
  await makeCoachCopy(match());
  expect(mockRender).not.toHaveBeenCalled();
  expect(useCoachCopy.getState().message).toMatch(/Wi-Fi/);
});

test('one dropped upload is tried again; a lasting failure is reported and nothing is recorded', async () => {
  mockUpload.mockRejectedValueOnce(new Error('network'));
  await makeCoachCopy(match());
  expect(useCoachCopy.getState().status).toBe('done');

  useAppStore.getState().mutateMatch('m1', () => match());
  mockUpload.mockRejectedValue(new Error('network'));
  await makeCoachCopy(match());
  expect(useCoachCopy.getState()).toMatchObject({ status: 'error', message: 'network' });
  expect(saved()).toBeUndefined();
});

test('cancelling stops before the next part and records nothing', async () => {
  mockUpload.mockImplementation(async () => cancelCoachCopy());
  await makeCoachCopy(match());
  expect(mockRender).toHaveBeenCalledTimes(1);
  expect(saved()).toBeUndefined();
  expect(useCoachCopy.getState().status).toBe('idle');
});
