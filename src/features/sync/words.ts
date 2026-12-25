/** The sentences on the Storage and Data & privacy screens. */
import { formatBytes, minutesOfVideo } from '@/domain/cloudBudget';
import type { UploadStatus } from '@/lib/cloud/uploads';
import { Place, placeOf, RecordingInfo } from './recordings';

export const PLACE_LABEL: Record<Place, string> = {
  both: 'On this device and backed up',
  uploading: 'Waiting to back up',
  phone: 'Only on this device',
  cloud: 'Only in the cloud',
  partial: 'Some parts are on another device',
  elsewhere: 'On the device that recorded it',
};

export function describeRecording(r: RecordingInfo): string {
  const place = placeOf(r);
  const progress = place === 'uploading' && r.partsInCloud > 0 ? `Backing up, ${r.partsInCloud} of ${r.parts} parts done` : PLACE_LABEL[place];
  return [progress, r.localBytes > 0 ? formatBytes(r.localBytes) : null, r.shared ? 'shared' : null].filter(Boolean).join(' · ');
}

export function describeUpload(u: UploadStatus, title: string | null): string | null {
  const what = title ?? 'your video';
  switch (u.state) {
    case 'idle':
      return null;
    case 'uploading':
      return `Backing up ${what}: ${u.done ?? 0} of ${u.total ?? 0} parts done.`;
    case 'offline':
      return 'Waiting for a connection. The backup continues by itself.';
    case 'wifi':
      return 'Waiting for Wi-Fi. The backup continues by itself.';
    case 'full':
    case 'error':
      return `${what}: ${u.message ?? 'the upload failed.'}`;
  }
}

const LONG_MIN = 120;

export function describeRoom(free: number): string {
  const min = minutesOfVideo(free);
  return `${formatBytes(free)} free, room for about ${min < LONG_MIN ? `${min} min` : `${Math.floor(min / 60)} hours`} of phone video`;
}
