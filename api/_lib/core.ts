/**
 * Server-side logic for the Vercel functions, written against small injected
 * dependencies so it can be unit tested without Supabase, ffmpeg or the network.
 */
import { z } from 'zod';
import { computeEnvelope, detectHits } from '../../src/domain/detection/hits';
import { DetectedPoint, segmentPoints } from '../../src/domain/detection/points';

export interface ApiResult {
  status: number;
  body: unknown;
}

const ok = (body: unknown): ApiResult => ({ status: 200, body });
const fail = (status: number, error: string): ApiResult => ({ status, body: { error } });

const MAX_SEGMENTS = 200;
const SAMPLE_RATE = 16000;

export const detectBody = z.object({
  segments: z
    .array(z.object({ path: z.string().min(1).max(300), offset: z.number().min(0).max(86400) }))
    .min(1)
    .max(MAX_SEGMENTS),
});

const SEGMENT_PATH = /^([0-9a-f-]{36})\/([0-9a-f-]{36})\/seg-\d{1,4}\.(mp4|mov|webm)$/i;

/** A segment path must live in the caller's own folder: {userId}/{ownerId}/seg-N.ext */
export function pathBelongsTo(path: string, userId: string): boolean {
  const m = SEGMENT_PATH.exec(path);
  return Boolean(m && m[1].toLowerCase() === userId.toLowerCase());
}

export interface DetectDeps {
  /** Resolve a bearer token to a user id, or null if invalid. */
  verifyUser: (token: string) => Promise<string | null>;
  /** Download a storage object as bytes (as that user). */
  download: (token: string, path: string) => Promise<Uint8Array>;
  /** Decode any audio/video bytes to mono float PCM at `sampleRate`. */
  decodeAudio: (bytes: Uint8Array, sampleRate: number) => Promise<Float32Array>;
}

export function bearer(header: string | null): string | null {
  const m = /^Bearer\s+(.+)$/i.exec(header ?? '');
  return m ? m[1].trim() : null;
}

export async function handleDetect(authHeader: string | null, rawBody: unknown, deps: DetectDeps): Promise<ApiResult> {
  const token = bearer(authHeader);
  if (!token) return fail(401, 'Sign in required.');
  const userId = await deps.verifyUser(token);
  if (!userId) return fail(401, 'Session expired. Sign in again.');

  const parsed = detectBody.safeParse(rawBody);
  if (!parsed.success) return fail(400, 'Invalid request.');
  if (new Set(parsed.data.segments.map((s) => s.path)).size !== parsed.data.segments.length) return fail(400, 'Invalid request.');
  if (!parsed.data.segments.every((s) => pathBelongsTo(s.path, userId))) return fail(403, 'You can only analyse your own video.');

  const hits: number[] = [];
  for (const seg of [...parsed.data.segments].sort((a, b) => a.offset - b.offset)) {
    try {
      const bytes = await deps.download(token, seg.path);
      const pcm = await deps.decodeAudio(bytes, SAMPLE_RATE);
      // An empty decode means a broken file or no audio track: fail loudly, never report "no points".
      if (pcm.length === 0) return fail(422, `No audio found in ${seg.path.split('/').pop()}. Was the microphone allowed while recording?`);
      detectHits(computeEnvelope(pcm, SAMPLE_RATE)).forEach((h) => hits.push(h + seg.offset));
    } catch (e) {
      // The details (server paths, tool output) are for the log, not for the caller.
      console.error('detect-points segment failed', e);
      return fail(502, `Could not read ${seg.path.split('/').pop()}.`);
    }
  }
  const points: DetectedPoint[] = segmentPoints(hits);
  return ok({ points, strikes: hits.length });
}

export interface ShareDeps {
  /** Looks up a non-deleted match by share token: its storage folder ({userId}/{matchId}) and video parts. */
  findShared: (token: string) => Promise<{ folder: string; segments: { index: number; offset: number; duration?: number; remotePath?: string }[]; coachCopy?: unknown } | null>;
  /** One answer per path; null when there is no such file. */
  signUrls: (paths: string[], expiresInSec: number) => Promise<(string | null)[]>;
}

const SHARE_URL_SEC = 60 * 60;
const coachCopyShape = z.array(z.object({ offset: z.number().min(0), duration: z.number().positive() })).max(1000);
export const SHARE_TOKEN = /^[a-f0-9]{16,64}$/i;

export async function handleShareVideo(token: string | null, deps: ShareDeps): Promise<ApiResult> {
  if (!token || !SHARE_TOKEN.test(token)) return fail(400, 'Invalid link.');
  const found = await deps.findShared(token);
  if (!found) return fail(404, 'Link not found.');
  // The path comes from a record its owner can edit, and signing bypasses RLS: only ever sign files
  // directly inside this match's own folder.
  const backedUp = found.segments.filter((s) => typeof s.remotePath === 'string' && s.remotePath === `${found.folder}/${s.remotePath.split('/').pop()}`);
  const copy = coachCopyShape.safeParse(found.coachCopy);
  const useCopy = backedUp.length < found.segments.length && copy.success && copy.data.length > 0;
  const files = useCopy
    ? copy.data.map((c, index) => ({ index, offset: c.offset, duration: c.duration as number | undefined, path: `${found.folder}/coach-${index}.mp4` }))
    : backedUp.map((s) => ({ index: s.index, offset: s.offset, duration: s.duration, path: s.remotePath as string }));
  // Seam Vision's result, for the overlays. Null when the match was never analysed.
  const [analysis, ...urls] = await deps.signUrls([`${found.folder}/vision.json`, ...files.map((f) => f.path)], SHARE_URL_SEC);
  const segments = files.flatMap(({ path: _path, ...f }, i) => (urls[i] ? [{ ...f, url: urls[i] }] : []));
  return ok({ segments, analysis });
}
