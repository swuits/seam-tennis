import { DEFAULT_FORMAT, Match, PracticeSession } from '@/domain/types';
import { listRecordings, placeOf, RecordingInfo } from '@/features/sync/recordings';

jest.mock('@/lib/video/videoStore', () => ({ segmentByteSize: async (v: { uri: string }) => (v.uri === 'here' ? 10 : null) }));

const base: RecordingInfo = { kind: 'match', id: 'm', title: '', at: '', localBytes: 20, complete: true, parts: 2, partsInCloud: 0, shared: false };

test('placeOf says where the video is', () => {
  expect(placeOf(base)).toBe('phone');
  expect(placeOf({ ...base, cloudCopy: 'keep', partsInCloud: 1 })).toBe('uploading');
  expect(placeOf({ ...base, partsInCloud: 2 })).toBe('both');
  expect(placeOf({ ...base, partsInCloud: 2, complete: false, localBytes: 0 })).toBe('cloud');
  expect(placeOf({ ...base, partsInCloud: 1, complete: false, localBytes: 10 })).toBe('partial');
  expect(placeOf({ ...base, complete: false, localBytes: 0 })).toBe('elsewhere');
});

test('matches and practice come as one list, newest first, only with video', async () => {
  const video = [{ index: 0, uri: 'here', offset: 0, remotePath: 'p' }, { index: 1, uri: 'gone', offset: 60 }];
  const match: Match = { id: 'm', kind: 'singles', myName: 'Me', opponentName: 'Alex', format: DEFAULT_FORMAT, firstServer: 'me', points: [], status: 'finished', createdAt: '1', updatedAt: '1', video, comments: [], shareToken: 't' };
  const session: PracticeSession = { id: 's', title: 'Serves', startedAt: '2', drills: [], video: [video[0]], updatedAt: '2' };
  const list = await listRecordings([match, { ...match, id: 'n', video: [] }], [session]);
  expect(list).toMatchObject([
    { id: 's', kind: 'session', title: 'Serves', complete: true, localBytes: 10 },
    { id: 'm', kind: 'match', title: 'vs Alex', complete: false, parts: 2, partsInCloud: 1, shared: true },
  ]);
});
