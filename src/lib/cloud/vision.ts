/**
 * Seam Vision from the app: queue an analysis job, follow its progress, fetch the result.
 * The heavy lifting runs in the vision worker (vision/seam_vision/worker.py).
 */
import { z } from 'zod';
import { Match } from '@/domain/types';
import { VisionResult, WorkerHeartbeat } from '@/domain/vision';
import { useAppStore, VisionEntry } from '@/store/useAppStore';
import { requireSupabase } from '../supabase';

const jobShape = z.object({
  id: z.string(),
  status: z.enum(['queued', 'running', 'done', 'error']),
  progress: z.number(),
  message: z.string().nullable(),
  result_path: z.string().nullable(),
});

const resultShape = z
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

export async function requestVision(match: Match): Promise<void> {
  const sb = requireSupabase();
  const { data } = await sb.auth.getUser();
  if (!data.user) throw new Error('Sign in to analyse video.');
  if (match.video.length === 0) throw new Error('This match has no video.');
  if (match.video.some((v) => !v.remotePath)) throw new Error('Back up the video first, then analyse it.');
  const segments = match.video.map((v) => ({ path: v.remotePath, offset: v.offset, duration: v.duration ?? null }));
  const { data: job, error } = await sb
    .from('vision_jobs')
    .insert({ match_id: match.id, segments, windows: rallyWindows(match) })
    .select('id,status,progress,message,result_path')
    .single();
  if (error || !job) throw new Error(`Could not queue the analysis: ${error?.message ?? 'unknown error'}`);
  setEntry(match.id, { jobId: job.id, status: 'queued', progress: 0, message: 'Waiting for the Seam Vision worker', result: undefined });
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
    setEntry(matchId, { status: 'done', progress: 1, message: j.message ?? undefined, resultPath: j.result_path, result: { ...light, ball: [] } });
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
