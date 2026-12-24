/**
 * Video backup to Supabase Storage, point finding on recorded video, and share links.
 */
import { fetch as expoFetch } from 'expo/fetch';
import { Platform } from 'react-native';
import { z } from 'zod';
import { computeEnvelope, detectHits } from '@/domain/detection/hits';
import { DetectedPoint, segmentPoints } from '@/domain/detection/points';
import { applyDetectedTimes } from '@/domain/matchOps';
import { Match, VideoSegment } from '@/domain/types';
import { chunkPath, chunkRanges, MAX_CHUNKS_AHEAD } from '@/domain/video';
import { newShareToken } from '@/lib/id';
import { syncNow } from '@/lib/sync';
import { localFileFor, readSegmentBlob, readSegmentRange, segmentByteSize } from '@/lib/video/videoStore';
import { useAppStore } from '@/store/useAppStore';
import { requireSupabase, webBaseUrl } from '../supabase';

export async function userId(): Promise<string> {
  const { data } = await requireSupabase().auth.getUser();
  if (!data.user) throw new Error('Sign in to back up video.');
  return data.user.id;
}

const extFor = (seg: VideoSegment): string => (seg.uri.endsWith('.mov') ? 'mov' : Platform.OS === 'web' ? 'webm' : 'mp4');
const mimeFor = (ext: string): string => (ext === 'mov' ? 'video/quicktime' : ext === 'webm' ? 'video/webm' : 'video/mp4');

/** Supabase's per-file upload limit on this plan. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

const mb = (bytes: number): string => `${Math.round(bytes / 1048576)} MB`;

export function tooLargeMessage(index: number, bytes: number): string {
  return `Video part ${index + 1} is ${mb(bytes)}, over the ${mb(MAX_UPLOAD_BYTES)} upload limit. New recordings are saved in 1-minute parts to stay under it.`;
}

async function uploadOne(path: string, seg: VideoSegment, ownerId: string): Promise<void> {
  const sb = requireSupabase();
  const { data, error } = await sb.storage.from('videos').createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw new Error(`Upload could not start: ${error?.message ?? 'unknown error'}`);
  if (Platform.OS === 'web') {
    const blob = await readSegmentBlob(seg);
    if (!blob) throw new Error('Video segment is missing on this device.');
    if (blob.size > MAX_UPLOAD_BYTES) throw new Error(tooLargeMessage(seg.index, blob.size));
    const res = await sb.storage.from('videos').uploadToSignedUrl(path, data.token, blob, { contentType: mimeFor(extFor(seg)) });
    if (res.error) throw new Error(`Upload failed: ${res.error.message}`);
    return;
  }
  const file = localFileFor(seg, ownerId);
  if (!file) throw new Error(`Video part ${seg.index + 1} isn't on this device any more. It may have been recorded on another device, or removed when Seam was deleted and reinstalled.`);
  const size = typeof file.size === 'number' ? file.size : 0;
  if (size > MAX_UPLOAD_BYTES) throw new Error(tooLargeMessage(seg.index, size));
  const res = await expoFetch(data.signedUrl, { method: 'PUT', body: file, headers: { 'content-type': mimeFor(extFor(seg)) } });
  if (res.status === 413) throw new Error(tooLargeMessage(seg.index, size));
  if (res.status === 400) {
    // Supabase Storage reports "too large" as a 400 whose body says 413 / EntityTooLarge.
    const body = typeof res.text === 'function' ? await res.text().catch(() => '') : '';
    if (/too large|EntityTooLarge|413/i.test(body)) throw new Error(tooLargeMessage(seg.index, size));
  }
  if (!res.ok) throw new Error(`Upload failed (${res.status}). Check your connection and try again.`);
}

/** Where a segment lives in storage (chunked uploads add ".part-NNN"). */
export const remoteBase = (uid: string, ownerId: string, seg: VideoSegment): string => `${uid}/${ownerId}/seg-${seg.index}.${extFor(seg)}`;

/** Bytes of a segment's local copy (null if it isn't on this device). */
export const localSize = (seg: VideoSegment, ownerId: string): Promise<number | null> => segmentByteSize(seg, ownerId);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const STREAM_WAIT_MS = 5000;

/** How many of this segment's chunks are still waiting in storage for the worker. */
async function chunksInCloud(base: string): Promise<number> {
  const slash = base.lastIndexOf('/');
  const { data, error } = await requireSupabase()
    .storage.from('videos')
    .list(base.slice(0, slash), { search: `${base.slice(slash + 1)}.part-`, limit: 100 });
  if (error) throw new Error(`Could not check the upload: ${error.message}`);
  return (data ?? []).length;
}

async function putChunk(path: string, body: Uint8Array | Blob, contentType: string): Promise<void> {
  const sb = requireSupabase();
  const { data, error } = await sb.storage.from('videos').createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw new Error(`Upload could not start: ${error?.message ?? 'unknown error'}`);
  if (Platform.OS === 'web') {
    const res = await sb.storage.from('videos').uploadToSignedUrl(path, data.token, body as Blob, { contentType });
    if (res.error) throw new Error(`Upload failed: ${res.error.message}`);
    return;
  }
  const res = await expoFetch(data.signedUrl, { method: 'PUT', body: body as never /* expo/fetch sends typed arrays as raw bytes */, headers: { 'content-type': contentType } });
  if (!res.ok) throw new Error(`Upload failed (${res.status}). Check your connection and try again.`);
}

export interface StreamOptions {
  ownerId: string;
  seg: VideoSegment;
  /** Storage path of the whole video; chunks are `${base}.part-NNN`. */
  base: string;
  /** First chunk still to send (resuming after the app was closed). */
  from: number;
  /** After each chunk: how many are done, of how many. */
  onChunk: (done: number, total: number) => void;
  /** The worker has fallen behind and the upload is pausing for it. */
  onWaiting?: (done: number, total: number) => void;
  /** Checked while paused: true when the analysis job has ended and the upload should stop. */
  isCancelled?: () => Promise<boolean>;
}

/**
 * Upload a video too big for one file, as byte chunks the worker joins back together. The
 * worker reads and deletes each chunk while this is still uploading, and this never gets more
 * than MAX_CHUNKS_AHEAD chunks ahead, so cloud storage use stays small however long the video is.
 */
export async function streamSegment(o: StreamOptions): Promise<number> {
  const size = await localSize(o.seg, o.ownerId);
  if (!size) throw new Error(`Video part ${o.seg.index + 1} isn't on this device any more.`);
  const ranges = chunkRanges(size);
  const total = ranges.length;
  for (let k = Math.max(0, o.from); k < total; k++) {
    while ((await chunksInCloud(o.base)) >= MAX_CHUNKS_AHEAD) {
      if (o.isCancelled && (await o.isCancelled())) throw new Error('The analysis stopped before the upload finished.');
      o.onWaiting?.(k, total);
      await sleep(STREAM_WAIT_MS);
    }
    const body = await readSegmentRange(o.seg, o.ownerId, ranges[k].start, ranges[k].end);
    // Labelled with the video's type: the bucket only accepts video (and JSON) uploads.
    await putChunk(chunkPath(o.base, k), body, mimeFor(extFor(o.seg)));
    o.onChunk(k + 1, total);
  }
  return total;
}

/** Number of chunks a local video will be sent in (0 if it isn't on this device). */
export async function chunkCount(seg: VideoSegment, ownerId: string): Promise<number> {
  const size = await localSize(seg, ownerId);
  return size ? chunkRanges(size).length : 0;
}

/** Uploads every segment not yet in the cloud. Reports progress as (done, total). */
export async function backupVideo(kind: 'match' | 'session', ownerId: string, segments: VideoSegment[], onProgress?: (done: number, total: number) => void): Promise<number> {
  const uid = await userId();
  const todo = segments.filter((s) => !s.remotePath);
  let done = 0;
  for (const seg of todo) {
    const path = `${uid}/${ownerId}/seg-${seg.index}.${extFor(seg)}`;
    await uploadOne(path, seg, ownerId);
    const updated = { ...seg, remotePath: path };
    if (kind === 'match') useAppStore.getState().addMatchSegment(ownerId, updated);
    else useAppStore.getState().addSessionSegment(ownerId, updated);
    onProgress?.(++done, todo.length);
  }
  return done;
}

export async function signedUrl(path: string): Promise<string | null> {
  const { data } = await requireSupabase().storage.from('videos').createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
}

const detectResponse = z.object({
  points: z.array(z.object({ startT: z.number(), endT: z.number(), hits: z.number(), rallyEstimate: z.number(), confidence: z.number(), hadFault: z.boolean() })),
});

/** Decode a segment's audio in the browser and find points locally (no upload needed). */
async function detectInBrowser(segments: VideoSegment[]): Promise<DetectedPoint[]> {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx({ sampleRate: 16000 });
  const hits: number[] = [];
  try {
    for (const seg of [...segments].sort((a, b) => a.offset - b.offset)) {
      const blob = await readSegmentBlob(seg);
      if (!blob) continue;
      const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
      const env = computeEnvelope(audio.getChannelData(0), audio.sampleRate);
      detectHits(env).forEach((h) => hits.push(h + seg.offset));
    }
  } finally {
    ctx.close().catch(() => undefined);
  }
  return segmentPoints(hits);
}

/** Phones: the server extracts the audio with ffmpeg and runs the same detector. */
async function detectOnServer(segments: VideoSegment[]): Promise<DetectedPoint[]> {
  const sb = requireSupabase();
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Sign in so Seam can analyse your video.');
  const missing = segments.filter((s) => !s.remotePath);
  if (missing.length) throw new Error('Back up the video first, then find points.');
  const res = await fetch(`${webBaseUrl()}/api/detect-points`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session.access_token}` },
    body: JSON.stringify({ segments: segments.map((s) => ({ path: s.remotePath, offset: s.offset })) }),
  });
  if (!res.ok) throw new Error(res.status === 401 ? 'Please sign in again.' : `Point detection failed (${res.status}).`);
  return detectResponse.parse(await res.json()).points;
}

export async function findPointsInVideo(match: Match): Promise<{ detected: number; applied: number }> {
  const detected = Platform.OS === 'web' ? await detectInBrowser(match.video) : await detectOnServer(match.video);
  const before = match.points.filter((p) => p.startT !== undefined).length;
  let applied = 0;
  useAppStore.getState().mutateMatch(match.id, (m) => {
    const next = applyDetectedTimes(m, detected);
    applied = next.points.filter((p) => p.startT !== undefined).length - before;
    return next;
  });
  return { detected: detected.length, applied };
}

export async function createShareLink(match: Match): Promise<string> {
  await userId();
  const token = match.shareToken ?? newShareToken();
  if (!match.shareToken) {
    useAppStore.getState().mutateMatch(match.id, (m) => ({ ...m, shareToken: token, updatedAt: new Date().toISOString() }));
  }
  await syncNow();
  return `${webBaseUrl()}/share/${token}`;
}
