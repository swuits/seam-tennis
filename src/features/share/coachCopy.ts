/**
 * A small copy of a match for coaches: just the points, at 720p. For recordings whose own files are
 * over the upload limit, such as an imported two-hour video. Runs outside React, so leaving the
 * screen doesn't stop it; closing the app does.
 */
import { create } from 'zustand';
import { AUDIO_BITRATE, coachParts } from '@/domain/exportPlan';
import { Match } from '@/domain/types';
import { renderVideo } from '@/features/export/renderer';
import { sourcesFor } from '@/features/export/sources';
import { ExportCancelled, RenderedVideo } from '@/features/export/types';
import { ensureRoom, MAX_UPLOAD_BYTES, userId } from '@/lib/cloud/videoCloud';
import { uploadGate } from '@/lib/network';
import { syncNow } from '@/lib/sync';
import { segmentByteSize } from '@/lib/video/videoStore';
import { useAppStore } from '@/store/useAppStore';
import { discardVideo, uploadVideo } from './uploadVideo';

interface Status {
  matchId?: string;
  status: 'idle' | 'working' | 'done' | 'error';
  progress: number;
  message?: string;
}
export const useCoachCopy = create<Status>()(() => ({ status: 'idle', progress: 0 }));

const UPLOAD_TRIES = 3;
let job: AbortController | null = null;

/** Is there a part that can't be uploaded as it is? */
export async function needsCoachCopy(match: Match): Promise<boolean> {
  const sizes = await Promise.all(match.video.filter((v) => !v.remotePath).map((v) => segmentByteSize(v, match.id)));
  return sizes.some((n) => (n ?? 0) > MAX_UPLOAD_BYTES);
}

/** Expected size in bytes, from the bitrates the copy is made with. */
export const coachCopySize = (match: Match): number => Math.round(coachParts(match).reduce((n, p) => n + (p.duration * (p.plan.bitrate + AUDIO_BITRATE)) / 8, 0));

async function upload(path: string, video: RenderedVideo): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await uploadVideo(path, video);
    } catch (e) {
      if (attempt >= UPLOAD_TRIES) throw e;
    }
  }
}

async function run(match: Match, signal: AbortSignal): Promise<void> {
  const uid = await userId();
  const gate = await uploadGate();
  if (gate !== 'ok') throw new Error(gate === 'wifi' ? 'Connect to Wi-Fi first, or allow uploads on mobile data under Storage.' : 'You’re offline. Connect and try again.');
  const parts = coachParts(match);
  if (parts.length === 0) throw new Error('This match has no video to copy.');
  await ensureRoom(coachCopySize(match), match.id);
  const sources = await sourcesFor(parts.map((p) => p.plan), match.video, match.id);
  const total = parts.reduce((n, p) => n + p.duration, 0);
  let done = 0;
  for (const part of parts) {
    if (signal.aborted) throw new ExportCancelled();
    const before = done;
    const video = await renderVideo(part.plan, sources, { signal, onProgress: (f) => useCoachCopy.setState({ progress: (before + f * part.duration) / total }) });
    try {
      await upload(`${uid}/${match.id}/coach-${part.index}.mp4`, video);
    } finally {
      discardVideo(video);
    }
    done += part.duration;
  }
  if (signal.aborted) throw new ExportCancelled();
  // Recorded only once every part is there, so a link never shows half a match.
  const coachCopy = parts.map(({ offset, duration }) => ({ offset, duration }));
  useAppStore.getState().mutateMatch(match.id, (m) => ({ ...m, coachCopy, updatedAt: new Date().toISOString() }));
  await syncNow();
}

export async function makeCoachCopy(match: Match): Promise<void> {
  if (useCoachCopy.getState().status === 'working') return;
  const mine = new AbortController();
  job = mine;
  useCoachCopy.setState({ matchId: match.id, status: 'working', progress: 0, message: undefined });
  try {
    await run(match, mine.signal);
    useCoachCopy.setState({ status: 'done', progress: 1 });
  } catch (e) {
    const stopped = e instanceof ExportCancelled || mine.signal.aborted;
    useCoachCopy.setState(stopped ? { status: 'idle', progress: 0 } : { status: 'error', message: e instanceof Error ? e.message : 'The copy could not be made.' });
  }
}

export const cancelCoachCopy = (): void => job?.abort();
