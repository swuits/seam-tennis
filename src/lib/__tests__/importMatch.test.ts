import { DEFAULT_FORMAT } from '@/domain/types';
import { useAppStore } from '@/store/useAppStore';

const mockAnalyse = jest.fn(async (_id: string) => undefined);
jest.mock('@/lib/cloud/vision', () => ({ analyseMatch: (id: string) => mockAnalyse(id) }));
const mockProbe = jest.fn(async (_u: string): Promise<number | null> => 4960);
jest.mock('@/lib/video/pickVideo', () => ({ probeDuration: (u: string) => mockProbe(u) }));
jest.mock('@/lib/video/videoStore', () => ({ saveSegment: async (owner: string, i: number) => `file:///docs/videos/${owner}/seg-${i}.mp4` }));

// eslint-disable-next-line import/first
import { importRecordedMatch, UNREADABLE_VIDEO } from '@/lib/importMatch';

const video = { uri: 'file:///cache/picked.mp4', name: 'final.mp4', durationSec: 4960, sizeBytes: 300 * 1048576 };

beforeEach(() => {
  useAppStore.getState().resetAll();
  jest.clearAllMocks();
});

test('creates a finished, imported match with the video kept in Seam’s folder, then analyses it', async () => {
  const m = await importRecordedMatch({ video, myName: 'Sabalenka', opponentName: 'Anisimova', format: DEFAULT_FORMAT, firstServer: 'me', surface: 'hard' });
  expect(m).toMatchObject({ myName: 'Sabalenka', opponentName: 'Anisimova', status: 'finished', source: 'imported', surface: 'hard', points: [] });
  expect(m.video).toEqual([{ index: 0, uri: `file:///docs/videos/${m.id}/seg-0.mp4`, offset: 0, duration: 4960 }]);
  expect(mockAnalyse).toHaveBeenCalledWith(m.id);
  expect(mockProbe).not.toHaveBeenCalled();
});

test('reads the length from the file when the picker did not say', async () => {
  const m = await importRecordedMatch({ video: { ...video, durationSec: null }, myName: '', opponentName: 'Alex', format: DEFAULT_FORMAT, firstServer: 'opp' });
  expect(m.video[0].duration).toBe(4960);
  expect(m.myName).toBe('Me');
});

test('an unreadable video leaves no half-made match behind', async () => {
  mockProbe.mockResolvedValueOnce(null);
  await expect(importRecordedMatch({ video: { ...video, durationSec: null }, myName: 'Me', opponentName: 'Alex', format: DEFAULT_FORMAT, firstServer: 'me' })).rejects.toThrow(UNREADABLE_VIDEO);
  expect(Object.keys(useAppStore.getState().matches)).toHaveLength(0);
  expect(mockAnalyse).not.toHaveBeenCalled();
});
