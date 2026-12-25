/** Every recording with video, match or practice, as one list for the Storage screen. */
import { CloudCopy, Match, PracticeSession, VideoSegment } from '@/domain/types';
import { segmentByteSize } from '@/lib/video/videoStore';
import type { RecordingKind } from '@/lib/cloud/videoCloud';

export interface RecordingInfo {
  kind: RecordingKind;
  id: string;
  title: string;
  at: string;
  /** Bytes on this device. */
  localBytes: number;
  /** Is the whole video on this device? */
  complete: boolean;
  parts: number;
  partsInCloud: number;
  shared: boolean;
  cloudCopy?: CloudCopy;
}

export type Place = 'both' | 'uploading' | 'phone' | 'cloud' | 'partial' | 'elsewhere';

/** Where a recording is, as one word for the label and the buttons. */
export function placeOf(r: RecordingInfo): Place {
  if (r.partsInCloud === r.parts) return r.complete ? 'both' : 'cloud';
  if (r.complete) return r.cloudCopy === 'keep' ? 'uploading' : 'phone';
  return r.localBytes > 0 || r.partsInCloud > 0 ? 'partial' : 'elsewhere';
}

async function measure(id: string, video: VideoSegment[]): Promise<Pick<RecordingInfo, 'localBytes' | 'complete' | 'parts' | 'partsInCloud'>> {
  const sizes = await Promise.all(video.map((v) => segmentByteSize(v, id).catch(() => null)));
  return {
    localBytes: sizes.reduce<number>((n, s) => n + (s ?? 0), 0),
    complete: sizes.every((s) => (s ?? 0) > 0),
    parts: video.length,
    partsInCloud: video.filter((v) => v.remotePath).length,
  };
}

export async function listRecordings(matches: Match[], sessions: PracticeSession[]): Promise<RecordingInfo[]> {
  const all = [
    ...matches.map(async (m) => ({ kind: 'match' as const, id: m.id, title: `vs ${m.opponentName}`, at: m.createdAt, shared: Boolean(m.shareToken), cloudCopy: m.cloudCopy, ...(await measure(m.id, m.video)) })),
    ...sessions.map(async (s) => ({ kind: 'session' as const, id: s.id, title: s.title, at: s.startedAt, shared: false, cloudCopy: s.cloudCopy, ...(await measure(s.id, s.video)) })),
  ];
  return (await Promise.all(all)).filter((r) => r.parts > 0).sort((a, b) => b.at.localeCompare(a.at));
}
