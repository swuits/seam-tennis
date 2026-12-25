import { RecordingInfo } from '@/features/sync/recordings';
import { describeRecording, describeRoom, describeUpload } from '@/features/sync/words';

const r: RecordingInfo = { kind: 'match', id: 'm', title: 'vs Alex', at: '', localBytes: 19_000_000, complete: true, parts: 4, partsInCloud: 1, shared: true, cloudCopy: 'keep' };

test('recordings', () => {
  expect(describeRecording(r)).toBe('Backing up, 1 of 4 parts done · 19 MB · shared');
  expect(describeRecording({ ...r, partsInCloud: 0, shared: false })).toBe('Waiting to back up · 19 MB');
  expect(describeRecording({ ...r, partsInCloud: 4, complete: false, localBytes: 0, shared: false })).toBe('Only in the cloud');
});

test('uploads', () => {
  expect(describeUpload({ state: 'idle' }, null)).toBeNull();
  expect(describeUpload({ state: 'uploading', done: 1, total: 3 }, 'vs Alex')).toBe('Backing up vs Alex: 1 of 3 parts done.');
  expect(describeUpload({ state: 'wifi' }, null)).toContain('Wi-Fi');
  expect(describeUpload({ state: 'offline' }, null)).toContain('connection');
  expect(describeUpload({ state: 'full', message: 'Cloud video is full.' }, 'vs Alex')).toBe('vs Alex: Cloud video is full.');
  expect(describeRoom(700_000_000)).toBe('700 MB free, room for about 35 min of phone video');
  expect(describeRoom(10_700_000_000)).toBe('10.7 GB free, room for about 9 hours of phone video');
});
