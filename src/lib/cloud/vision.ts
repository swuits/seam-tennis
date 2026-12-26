/**
 * Seam Vision from the app: queue an analysis job, follow its progress, fetch the result.
 * The heavy lifting runs in the vision worker (vision/seam_vision/worker.py).
 */
import { z } from 'zod';
import { autoScore } from '@/domain/autoscore';
import { replacePoints } from '@/domain/matchOps';
import { replay } from '@/domain/scoring';
import { Match } from '@/domain/types';
import { newId } from '@/lib/id';
import { chunkPath } from '@/domain/video';
import { backupVideo, chunkCount, localSize, MAX_UPLOAD_BYTES, remoteBase, streamSegment, userId } from './videoCloud';
import { VisionResult, WorkerHeartbeat } from '@/domain/vision';
import { StreamProgress, useAppStore, VisionEntry } from '@/store/useAppStore';
import { uploadGate } from '@/lib/network';
import { requireSupabase } from '../supabase';

const jobShape = z.object({
  id: z.string(),
  status: z.enum(['queued', 'running', 'done', 'error']),
  progress: z.number(),
  message: z.string().nullable(),
  result_path: z.string().nullable(),
});

/** Also used for the analysis that comes with a share link. */
export const resultShape = z
  .object({
    version: z.number(),
    court: z.object({ normToCourt: z.array(z.array(z.number())), courtToNorm: z.array(z.array(z.number())), keypoints: z.array(z.tuple([z.number(), z.number()])) }).passthrough().nullable(),
    ball: z.array(z.tuple([z.number(), z.number(), z.number()])),
    bounces: z.array(z.object({ t: z.number(), img: z.tuple([z.number(), z.number()]), court: z.tuple([z.number(), z.number()]), rallyCall: z.enum(['in', 'out', 'close']), marginM: z.number() }).passthrough()),
    hits: z.array(z.number()),
    players: z.array(z.object({ t: z.number() }).passthrough()),
  })
  .passthrough();

/** Full ball tracks are large; keep them in memory only, keyed by match. */
const ballCache = new Map<string, VisionResult['ball']>();

/** Rally windows from scored points (padding added by the worker). Null = analyse everything. */
export function rallyWindows(match: Match): [number, number][] | null {
  const timed = match.points.filter((p) => p.startT !== undefined && p.endT !== undefined);
  if (timed.length < Math.max(1, match.points.length / 2)) return null;
  return timed.map((p) => [Math.max(0, (p.startT as number) - 2), (p.endT as number) + 1]);
}

const setEntry = (matchId: string, patch: Partial<VisionEntry>): void => useAppStore.getState().setVision(matchId, patch);

/**
 * Queue the analysis. `stream` lists videos that will be sent in chunks *after* the job is
 * queued (the worker reads them as they arrive); everything else must already be uploaded.
 */
export async function requestVision(match: Match, stream: Record<string, StreamProgress> = {}): Promise<void> {
  const sb = requireSupabase();
  const { data } = await sb.auth.getUser();
  if (!data.user) throw new Error('Sign in to analyse video.');
  if (match.video.length === 0) throw new Error('This match has no video.');
  if (match.video.some((v) => !v.remotePath && !stream[v.index])) throw new Error('Back up the video first, then analyse it.');
  const segments = match.video.map((v) => {
    const s = stream[v.index];
    if (!s) return { path: v.remotePath, offset: v.offset, duration: v.duration ?? null };
    // Chunks are deleted by the worker once received ("ephemeral"): the video itself stays on the phone.
    return { path: s.base, parts: Array.from({ length: s.total }, (_, k) => chunkPath(s.base, k)), ephemeral: true, offset: v.offset, duration: v.duration ?? null };
  });
  const { data: job, error } = await sb
    .from('vision_jobs')
    .insert({ match_id: match.id, segments, windows: rallyWindows(match) })
    .select('id,status,progress,message,result_path')
    .single();
  if (error || !job) throw new Error(`Could not queue the analysis: ${error?.message ?? 'unknown error'}`);
  const streaming = Object.keys(stream).length > 0;
  setEntry(match.id, {
    jobId: job.id,
    status: streaming ? 'uploading' : 'queued',
    progress: 0,
    message: streaming ? 'Uploading video' : 'Waiting for the Seam Vision worker',
    result: undefined,
    stream: streaming ? stream : undefined,
  });
}

async function downloadResult(path: string): Promise<VisionResult> {
  const { data, error } = await requireSupabase().storage.from('videos').download(path);
  if (error || !data) throw new Error('Could not download the analysis.');
  const parsed = resultShape.safeParse(JSON.parse(await data.text()));
  if (!parsed.success) throw new Error('The analysis file was not in the expected format.');
  return parsed.data as unknown as VisionResult;
}

/** Poll once. Returns the entry after the update. */
export async function refreshVision(matchId: string): Promise<VisionEntry | undefined> {
  const entry = useAppStore.getState().vision[matchId];
  if (!entry?.jobId) return entry;
  const { data, error } = await requireSupabase().from('vision_jobs').select('id,status,progress,message,result_path').eq('id', entry.jobId).maybeSingle();
  if (error) throw new Error('Could not check the analysis status.');
  const job = jobShape.safeParse(data);
  if (!job.success) {
    setEntry(matchId, { status: 'error', message: 'The analysis job disappeared. Start it again.' });
    return useAppStore.getState().vision[matchId];
  }
  const j = job.data;
  if (j.status === 'done' && j.result_path) {
    const result = await downloadResult(j.result_path);
    ballCache.set(matchId, result.ball);
    const { ball: _heavy, ...light } = result;
    setEntry(matchId, { status: 'done', progress: 1, message: j.message ?? undefined, resultPath: j.result_path, result: { ...light, ball: [] }, stream: undefined });
    applyAutoScoreIfUnscored(matchId);
  } else {
    setEntry(matchId, { status: j.status, progress: j.progress, message: j.message ?? undefined });
  }
  return useAppStore.getState().vision[matchId];
}

/** Full ball track for the review overlay (downloaded on demand, cached in memory). */
export async function loadBallTrack(matchId: string): Promise<VisionResult['ball']> {
  const cached = ballCache.get(matchId);
  if (cached) return cached;
  const path = useAppStore.getState().vision[matchId]?.resultPath;
  if (!path) return [];
  const result = await downloadResult(path);
  ballCache.set(matchId, result.ball);
  return result.ball;
}

const heartbeatShape = z.object({ last_seen: z.string(), status: z.enum(['idle', 'busy']), queued: z.number() });

/** Latest worker heartbeat, or null if none has ever been recorded. */
export async function fetchWorkerHeartbeat(): Promise<WorkerHeartbeat | null> {
  const { data, error } = await requireSupabase().from('vision_workers').select('last_seen,status,queued').order('last_seen', { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error('Could not check the worker.');
  const parsed = heartbeatShape.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/**
 * If you didn't score this match yourself, fill in Seam's score as soon as the analysis lands
 * (uncertain points stay flagged "Check this"). Never overwrites points you entered.
 * Returns the number of points applied.
 */
export function applyAutoScoreIfUnscored(matchId: string): number {
  const state = useAppStore.getState();
  const match = state.matches[matchId];
  const result = state.vision[matchId]?.result;
  if (!match || !result) return 0;
  if (match.points.some((p) => !p.auto)) return 0; // you scored it: Seam only offers a second opinion
  const proposal = autoScore({ format: match.format, firstServer: match.firstServer }, result, () => newId());
  if (proposal.points.length === 0) return 0;
  state.mutateMatch(matchId, (m) => {
    const next = replacePoints(m, proposal.points);
    const won = Boolean(replay(next.format, next.firstServer, next.points).state.winner);
    return { ...next, status: won ? 'finished' : next.status === 'live' ? 'live' : 'abandoned' };
  });
  return proposal.points.length;
}

/** Matches with an upload or analysis start in progress in this session. */
const inFlight = new Set<string>();

const uploadMessage = (stream: Record<string, StreamProgress>): { message: string; progress: number } => {
  const all = Object.values(stream);
  const done = all.reduce((n, s) => n + s.done, 0);
  const total = all.reduce((n, s) => n + s.total, 0);
  return { message: `Uploading video (${Math.round((done / Math.max(1, total)) * 100)}%) · keep Seam open`, progress: total ? done / total : 0 };
};

const WAITING = {
  worker: 'Uploading · waiting for your Mac to catch up',
  offline: 'Upload paused · no connection',
  wifi: 'Upload paused · waiting for Wi-Fi',
} as const;

async function jobEnded(jobId: string): Promise<boolean> {
  const { data } = await requireSupabase().from('vision_jobs').select('id,status,progress,message,result_path').eq('id', jobId).maybeSingle();
  const job = jobShape.safeParse(data);
  return !job.success || job.data.status === 'done' || job.data.status === 'error';
}

/** Send (or resume sending) every chunked video for a queued job, then hand over to polling. */
async function runStreams(matchId: string): Promise<void> {
  const entry = useAppStore.getState().vision[matchId];
  const match = useAppStore.getState().matches[matchId];
  if (!entry?.jobId || !entry.stream || !match) return;
  const jobId = entry.jobId;
  for (const [index, s] of Object.entries(entry.stream)) {
    const seg = match.video.find((v) => String(v.index) === index);
    if (!seg) throw new Error('A video part of this match is missing.');
    await streamSegment({
      ownerId: matchId,
      seg,
      base: s.base,
      from: s.done,
      onChunk: (done, total) => {
        const next = { ...(useAppStore.getState().vision[matchId]?.stream ?? {}), [index]: { ...s, done, total } };
        setEntry(matchId, { stream: next, ...uploadMessage(next) });
      },
      onWaiting: (_done, _total, reason) => setEntry(matchId, { message: WAITING[reason] }),
      isCancelled: () => jobEnded(jobId),
    });
  }
  setEntry(matchId, { status: 'queued', message: 'Upload finished · analysing on your Mac' });
}

/** Back up the video if needed, then queue the analysis — progress is reported on the entry. */
export async function analyseMatch(matchId: string): Promise<void> {
  const current = (): Match | undefined => useAppStore.getState().matches[matchId];
  const m = current();
  if (!m) throw new Error('Match not found.');
  // Claim the match synchronously, before any await, so the match page and the background
  // pass can never both start an analysis (which would make the worker do it twice).
  if (inFlight.has(matchId)) return;
  inFlight.add(matchId);
  const pending = m.video.filter((v) => !v.remotePath);
  setEntry(matchId, { status: 'uploading', progress: 0, message: pending.length ? 'Preparing the upload' : 'Starting analysis', jobId: undefined, result: undefined, stream: undefined });
  try {
    // Videos over the 50 MB file limit (imports, old long recordings) are streamed in chunks
    // after the job is queued; the rest are backed up as normal first.
    const sizes = await Promise.all(pending.map((v) => localSize(v, matchId)));
    // Unless you asked for a backup, *every* part is streamed: the pieces are deleted as the worker
    // reads them. A normal upload would leave the whole match in the cloud (1 GB is ~50 minutes).
    const keep = m.cloudCopy === 'keep';
    const big = pending.filter((_, i) => sizes[i] !== null && (!keep || (sizes[i] as number) > MAX_UPLOAD_BYTES));
    const small = pending.filter((v) => !big.includes(v));
    if (small.length) {
      await backupVideo('match', matchId, small, (done, total) =>
        setEntry(matchId, { progress: done / total, message: `Uploading video (${done} of ${total})` }),
      );
    }
    const stream: Record<string, StreamProgress> = {};
    if (big.length) {
      const uid = await userId();
      for (const v of big) stream[v.index] = { base: remoteBase(uid, matchId, v), done: 0, total: await chunkCount(v, matchId) };
    }
    await requestVision(current() as Match, stream);
    if (big.length) await runStreams(matchId);
  } catch (e) {
    setEntry(matchId, { status: 'error', message: e instanceof Error ? e.message : 'Could not start the analysis.' });
    throw e;
  } finally {
    inFlight.delete(matchId);
  }
}

/**
 * An upload that stopped because the app was closed: chunked uploads continue from the last
 * chunk sent; anything else starts over (already-uploaded parts are skipped).
 */
export async function resumeUpload(matchId: string): Promise<void> {
  const entry = useAppStore.getState().vision[matchId];
  if (!entry || entry.status !== 'uploading' || inFlight.has(matchId)) return;
  if (!entry.jobId || !entry.stream) {
    setEntry(matchId, { status: 'idle', progress: 0, message: undefined });
    return;
  }
  inFlight.add(matchId);
  try {
    if (await jobEnded(entry.jobId)) {
      setEntry(matchId, { status: 'error', message: 'The upload was interrupted for too long. Analyse it again.', stream: undefined });
      return;
    }
    await runStreams(matchId);
  } catch (e) {
    setEntry(matchId, { status: 'error', message: e instanceof Error ? e.message : 'The upload failed.' });
  } finally {
    inFlight.delete(matchId);
  }
}

/** Should this match be analysed automatically right now? */
export function shouldAutoAnalyse(match: Match | undefined, entry: VisionEntry | undefined, enabled: boolean): boolean {
  if (!enabled || !match || match.status === 'live' || match.video.length === 0) return false;
  if (match.video.some((v) => v.duration === undefined)) return false; // still recording / saving
  return !entry || entry.status === 'idle';
}

let autoRunning = false;

/**
 * Background pass (called by AutoSync): start analysis for finished matches with video,
 * and keep active jobs' status fresh so results (and auto-scores) arrive without opening the match.
 */
export async function visionBackgroundPass(): Promise<void> {
  if (autoRunning) return;
  autoRunning = true;
  try {
    const s = useAppStore.getState();
    for (const [id, entry] of Object.entries(s.vision)) {
      if (entry.status === 'queued' || entry.status === 'running') await refreshVision(id).catch(() => undefined);
      // Long uploads run in the background of this pass (not awaited), so polling keeps going.
      if (entry.status === 'uploading' && !inFlight.has(id)) void resumeUpload(id);
    }
    const fresh = useAppStore.getState();
    // Starting by itself on mobile data could cost gigabytes.
    if ((await uploadGate()) !== 'ok') return;
    const next = Object.values(fresh.matches).find((m) => shouldAutoAnalyse(m, fresh.vision[m.id], fresh.settings.autoAnalyse));
    if (next && !inFlight.has(next.id)) void analyseMatch(next.id).catch(() => undefined); // errors are shown on the match
  } finally {
    autoRunning = false;
  }
}
