/**
 * Video backup to Supabase Storage, point finding on recorded video, and share links.
 */
import { fetch as expoFetch } from 'expo/fetch';
import { Platform } from 'react-native';
import { z } from 'zod';
import { computeEnvelope, detectHits } from '@/domain/detection/hits';
import { DetectedPoint, segmentPoints } from '@/domain/detection/points';
import { applyDetectedTimes } from '@/domain/matchOps';
import { backoffMs, formatBytes, planCleanup } from '@/domain/cloudBudget';
import { CloudCopy, Match, PracticeSession, VideoSegment } from '@/domain/types';
import { chunkPath, chunkRanges, MAX_CHUNKS_AHEAD } from '@/domain/video';
import { newShareToken } from '@/lib/id';
import { syncNow } from '@/lib/sync';
import { uploadGate } from '@/lib/network';
import { deleteOwner, localFileFor, readSegmentBlob, readSegmentRange, segmentByteSize } from '@/lib/video/videoStore';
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

const startError = (error: { message: string } | null): Error =>
  /row-level security/i.test(error?.message ?? '') ? new CloudFullError('Cloud video is full. Remove a backup under Storage; the video stays on your phone.') : new Error(`Upload could not start: ${error?.message ?? 'unknown error'}`);

export type RecordingKind = 'match' | 'session';

const recording = (kind: RecordingKind, id: string): Match | PracticeSession | undefined => {
  const s = useAppStore.getState();
  return kind === 'match' ? s.matches[id] : s.sessions[id];
};

/** Change a recording's cloud details. Stamped, so the other devices know which change is newest. */
function setCloud(kind: RecordingKind, id: string, path: (seg: VideoSegment) => string | undefined, cloudCopy?: CloudCopy): void {
  const now = new Date().toISOString();
  const patch = <T extends Match | PracticeSession>(r: T): T => ({
    ...r,
    ...(cloudCopy ? { cloudCopy } : {}),
    video: r.video.map((v) => (path(v) === v.remotePath ? v : { ...v, remotePath: path(v), cloudAt: now })),
    updatedAt: now,
  });
  if (kind === 'match') useAppStore.getState().mutateMatch(id, patch);
  else useAppStore.getState().mutateSession(id, patch);
}

const FOLDER_LIMIT = 1000;

/** What is really in the cloud for one recording: path → size. */
async function cloudFiles(uid: string, ownerId: string): Promise<Map<string, number>> {
  const { data, error } = await requireSupabase().storage.from('videos').list(`${uid}/${ownerId}`, { limit: FOLDER_LIMIT });
  if (error) throw new Error(`Could not check your backup: ${error.message}`);
  return new Map((data ?? []).map((f) => [`${uid}/${ownerId}/${f.name}`, Number((f.metadata as { size?: number } | null)?.size ?? 0)]));
}

const summaryShape = z.object({
  plan: z.string(),
  label: z.string(),
  limit: z.number(),
  expiresAt: z.string().nullable(),
  used: z.number(),
  streaming: z.number(),
  owners: z.record(z.string(), z.number()),
});
export type StorageSummary = z.infer<typeof summaryShape>;

/** Plan and cloud video use. Null when the server doesn't have budgets yet. */
export async function storageSummary(): Promise<StorageSummary | null> {
  const { data, error } = await requireSupabase().rpc('storage_summary');
  if (error?.code === 'PGRST202' || error?.code === '42883') return null;
  if (error) throw new Error(`Could not check cloud storage: ${error.message}`);
  return summaryShape.parse(data);
}

export class CloudFullError extends Error {}
const fullMessage = (s: StorageSummary, needed: number): string =>
  `Cloud video is full: ${formatBytes(s.used)} of ${formatBytes(s.limit)} used, and this needs ${formatBytes(needed)}. Remove a backup under Storage; the video stays on your phone.`;

/** True when this device holds every part of a recording. */
async function allOnDevice(ownerId: string, video: readonly VideoSegment[]): Promise<boolean> {
  const sizes = await Promise.all(video.map((v) => segmentByteSize(v, ownerId)));
  return video.length > 0 && sizes.every((n) => (n ?? 0) > 0);
}

/** Make sure `needed` bytes fit, first removing old cloud copies nobody asked for. */
export async function ensureRoom(needed: number, exceptId: string): Promise<void> {
  const summary = await storageSummary();
  if (!summary) return;
  const over = summary.used + needed - summary.limit;
  if (over <= 0) return;
  const s = useAppStore.getState();
  const items = await Promise.all(
    Object.entries(summary.owners)
      .filter(([id]) => id !== exceptId)
      .map(async ([ownerId, bytes]) => {
        const m = s.matches[ownerId] as Match | undefined;
        const r = m ?? (s.sessions[ownerId] as PracticeSession | undefined);
        const busy = ['uploading', 'queued', 'running'].includes(s.vision[ownerId]?.status ?? '');
        return {
          ownerId,
          bytes,
          playedAt: m?.createdAt ?? (r as PracticeSession | undefined)?.startedAt ?? '',
          wanted: r?.cloudCopy === 'keep' || Boolean(m?.shareToken) || busy,
          safeOnDevice: r ? await allOnDevice(ownerId, r.video) : false,
        };
      }),
  );
  const plan = planCleanup(items, over);
  if (!plan.enough) throw new CloudFullError(fullMessage(summary, needed));
  for (const id of plan.remove) await removeFromCloud(s.matches[id] ? 'match' : 'session', id);
}

/**
 * Remove a recording's video from the cloud. Whatever is on the phone stays there. When this device
 * doesn't have the whole video, the cloud may hold the only copy, so that must be allowed explicitly.
 */
export async function removeFromCloud(kind: RecordingKind, ownerId: string, choice?: CloudCopy, options: { evenIfLastCopy?: boolean } = {}): Promise<void> {
  const uid = await userId();
  const r = recording(kind, ownerId);
  if (r && !options.evenIfLastCopy && !(await allOnDevice(ownerId, r.video))) throw new Error('This device doesn’t have the whole video, so the backup may be the only copy.');
  const files = [...(await cloudFiles(uid, ownerId)).keys()].filter((p) => !p.endsWith('.json')); // the analysis stays
  if (files.length) {
    const { error } = await requireSupabase().storage.from('videos').remove(files);
    if (error) throw new Error(`Could not remove the backup: ${error.message}`);
  }
  if (recording(kind, ownerId)) setCloud(kind, ownerId, () => undefined, choice);
  // The files just removed include the small copy made for share links.
  if (kind === 'match' && useAppStore.getState().matches[ownerId]?.coachCopy?.length) useAppStore.getState().mutateMatch(ownerId, (m) => ({ ...m, coachCopy: [] }));
}

/** Delete everything the cloud holds for a deleted recording, and stop any analysis of it. */
export async function purgeCloud(ownerId: string): Promise<void> {
  const uid = await userId();
  const sb = requireSupabase();
  const { error: jobError } = await sb.from('vision_jobs').delete().eq('match_id', ownerId);
  if (jobError) throw new Error(jobError.message);
  const files = [...(await cloudFiles(uid, ownerId)).keys()];
  if (files.length === 0) return;
  const { error } = await sb.storage.from('videos').remove(files);
  if (error) throw new Error(error.message);
}

/**
 * Remove a recording from this phone to free space. Refused unless every part is in the cloud
 * right now at exactly the same size, so this can never delete the only copy.
 */
export async function freeUpDevice(kind: RecordingKind, ownerId: string): Promise<number> {
  const uid = await userId();
  const r = recording(kind, ownerId);
  if (!r) throw new Error('Recording not found.');
  const cloud = await cloudFiles(uid, ownerId);
  let bytes = 0;
  for (const seg of r.video) {
    const size = await segmentByteSize(seg, ownerId);
    if (size === null) continue; // already gone from here
    if (!seg.remotePath || cloud.get(seg.remotePath) !== size) throw new Error('This video isn’t fully backed up yet, so it was not removed from this device.');
    bytes += size;
  }
  // From now on the cloud copy is the only one: make sure it is never cleaned up.
  setCloud(kind, ownerId, (v) => v.remotePath, 'keep');
  await deleteOwner(ownerId);
  return bytes;
}

async function uploadOne(path: string, seg: VideoSegment, ownerId: string): Promise<void> {
  const sb = requireSupabase();
  const { data, error } = await sb.storage.from('videos').createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw startError(error);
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
  // iOS finishes this upload even while Seam is in the background or the phone is locked.
  const res = await file.createUploadTask(data.signedUrl, { httpMethod: 'PUT', headers: { 'content-type': mimeFor(extFor(seg)) }, sessionType: 'background' }).uploadAsync();
  // Supabase Storage reports "too large" as 413, or as a 400 whose body says so.
  if (res.status === 413 || (res.status === 400 && /too large|EntityTooLarge|413/i.test(res.body))) throw new Error(tooLargeMessage(seg.index, size));
  if (res.status < 200 || res.status >= 300) throw new Error(`Upload failed (${res.status}). Check your connection and try again.`);
}

/** Where a segment lives in storage (chunked uploads add ".part-NNN"). */
export const remoteBase = (uid: string, ownerId: string, seg: VideoSegment): string => `${uid}/${ownerId}/seg-${seg.index}.${extFor(seg)}`;

/** Bytes of a segment's local copy (null if it isn't on this device). */
export const localSize = (seg: VideoSegment, ownerId: string): Promise<number | null> => segmentByteSize(seg, ownerId);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const STREAM_WAIT_MS = 5000;
/** With growing waits this rides out about five minutes of trouble. */
const MAX_CHUNK_TRIES = 9;
class StreamStopped extends Error {}

/** How many chunks of this recording (all its parts) are still waiting in storage for the worker. */
async function chunksInCloud(base: string): Promise<number> {
  const { data, error } = await requireSupabase().storage.from('videos').list(base.slice(0, base.lastIndexOf('/')), { limit: FOLDER_LIMIT });
  if (error) throw new Error(`Could not check the upload: ${error.message}`);
  return (data ?? []).filter((f) => f.name.includes('.part-')).length;
}

async function putChunk(path: string, body: Uint8Array | Blob, contentType: string): Promise<void> {
  const sb = requireSupabase();
  const { data, error } = await sb.storage.from('videos').createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw startError(error);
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
  /** The upload is pausing: the worker has fallen behind, or there's no (Wi-Fi) connection. */
  onWaiting?: (done: number, total: number, reason: 'worker' | 'offline' | 'wifi') => void;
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
  let failures = 0;
  for (let k = Math.max(0, o.from); k < total; ) {
    try {
      const gate = await uploadGate();
      const reason = gate !== 'ok' ? gate : (await chunksInCloud(o.base)) >= MAX_CHUNKS_AHEAD ? 'worker' : null;
      if (reason) {
        if (reason !== 'offline' && o.isCancelled && (await o.isCancelled())) throw new StreamStopped('The analysis stopped before the upload finished.');
        o.onWaiting?.(k, total, reason);
        await sleep(STREAM_WAIT_MS);
        continue;
      }
      const body = await readSegmentRange(o.seg, o.ownerId, ranges[k].start, ranges[k].end);
      // Labelled with the video's type: the bucket only accepts video (and JSON) uploads.
      await putChunk(chunkPath(o.base, k), body, mimeFor(extFor(o.seg)));
      failures = 0;
      o.onChunk(++k, total);
    } catch (e) {
      // A dropped connection halfway through two hours of video must not end the upload.
      const localProblem = (await localSize(o.seg, o.ownerId)) !== size;
      if (e instanceof StreamStopped || localProblem || ++failures >= MAX_CHUNK_TRIES) throw e;
      await sleep(backoffMs(failures - 1));
    }
  }
  return total;
}

/** Number of chunks a local video will be sent in (0 if it isn't on this device). */
export async function chunkCount(seg: VideoSegment, ownerId: string): Promise<number> {
  const size = await localSize(seg, ownerId);
  return size ? chunkRanges(size).length : 0;
}

/**
 * Back a recording up: uploads every part that isn't in the cloud, and keeps it there. Safe to run
 * again at any time. It compares against what the cloud really holds, so a part whose upload finished
 * after the app was closed isn't sent twice, and one that went missing is sent again.
 */
export async function backupVideo(kind: RecordingKind, ownerId: string, segments: VideoSegment[], onProgress?: (done: number, total: number) => void): Promise<number> {
  const uid = await userId();
  if (recording(kind, ownerId) && recording(kind, ownerId)?.cloudCopy !== 'keep') setCloud(kind, ownerId, (v) => v.remotePath, 'keep');
  const cloud = await cloudFiles(uid, ownerId);
  const parts = await Promise.all(segments.map(async (seg) => ({ seg, size: await segmentByteSize(seg, ownerId), path: seg.remotePath ?? remoteBase(uid, ownerId, seg) })));
  const mark = (seg: VideoSegment, path: string) => setCloud(kind, ownerId, (v) => (v.index === seg.index ? path : v.remotePath));
  const isThere = (p: (typeof parts)[number]) => cloud.has(p.path) && (p.size === null || cloud.get(p.path) === p.size);
  parts.filter((p) => isThere(p) && !p.seg.remotePath).forEach((p) => mark(p.seg, p.path));

  const todo = parts.filter((p) => !isThere(p));
  if (todo.length === 0) return 0;
  await ensureRoom(todo.reduce((n, p) => n + (p.size ?? 0), 0), ownerId);
  let done = 0;
  for (const { seg, path } of todo) {
    await uploadOne(path, seg, ownerId);
    mark(seg, path);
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

/** `backup: false` for recordings too big to upload; their link shows a small copy instead. */
export async function createShareLink(match: Match, { backup = true }: { backup?: boolean } = {}): Promise<string> {
  await userId();
  const token = match.shareToken ?? newShareToken();
  if (!match.shareToken) {
    // Viewers watch the cloud copy, so sharing also asks for a backup (uploaded in the background).
    useAppStore.getState().mutateMatch(match.id, (m) => ({ ...m, shareToken: token, cloudCopy: backup && m.video.length ? 'keep' : m.cloudCopy, updatedAt: new Date().toISOString() }));
  }
  await syncNow();
  return `${webBaseUrl()}/share/${token}`;
}

/** Switch a share link off for good. A new link gets a new address. */
export async function revokeShareLink(matchId: string): Promise<void> {
  useAppStore.getState().mutateMatch(matchId, (m) =>
    m.shareToken ? { ...m, shareToken: undefined, revokedTokens: [...(m.revokedTokens ?? []), m.shareToken], updatedAt: new Date().toISOString() } : m,
  );
  await syncNow();
}
