/**
 * Real implementations of the server dependencies (Supabase + ffmpeg).
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import ffmpegStatic from 'ffmpeg-static';
import { DetectDeps, ShareDeps } from './core';

const env = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`Server is missing ${name}`);
  return v;
};

const supabaseUrl = (): string => process.env.SUPABASE_URL ?? env('EXPO_PUBLIC_SUPABASE_URL');
const publishableKey = (): string => process.env.SUPABASE_PUBLISHABLE_KEY ?? env('EXPO_PUBLIC_SUPABASE_KEY');

/**
 * Run ffmpeg to turn any media bytes into raw mono f32le PCM.
 * The input goes through a temp file, not stdin: phone MP4/MOV files keep their
 * index (moov atom) at the end, which ffmpeg cannot reach on a non-seekable pipe.
 */
async function ffmpegToPcm(bytes: Uint8Array, sampleRate: number): Promise<Float32Array> {
  const dir = await mkdtemp(join(tmpdir(), 'seam-'));
  const input = join(dir, 'segment');
  try {
    await writeFile(input, bytes);
    return await runFfmpeg(input, sampleRate);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Longer than any upload can be useful; stops a tiny file that unpacks into hours of sound. */
const MAX_AUDIO_SEC = 1800;

/**
 * The input is whatever a user uploaded. Accept real video files only: ffmpeg also reads playlist
 * formats that can point at files on this server or at other addresses.
 */
export const ffmpegArgs = (inputPath: string, sampleRate: number): string[] => [
  '-hide_banner', '-loglevel', 'error', '-nostdin',
  '-protocol_whitelist', 'file', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm',
  '-i', inputPath, '-t', String(MAX_AUDIO_SEC), '-vn', '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', 'pipe:1',
];

function runFfmpeg(inputPath: string, sampleRate: number): Promise<Float32Array> {
  const bin = (ffmpegStatic as unknown as string | null) ?? 'ffmpeg';
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, ffmpegArgs(inputPath, sampleRate));
    const chunks: Buffer[] = [];
    let stderr = '';
    proc.stdout.on('data', (c: Buffer) => chunks.push(c));
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString();
    });
    proc.on('error', reject);
    proc.on('close', (code: number | null) => {
      if (code !== 0) {
        reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(0, 200)}`));
        return;
      }
      const buf = Buffer.concat(chunks);
      const aligned = new Float32Array(buf.byteLength / 4);
      new Uint8Array(aligned.buffer).set(buf.subarray(0, aligned.length * 4));
      resolve(aligned);
    });
  });
}

export const detectDeps: DetectDeps = {
  verifyUser: async (token) => {
    const sb = createClient(supabaseUrl(), publishableKey(), { auth: { persistSession: false } });
    const { data, error } = await sb.auth.getUser(token);
    return error || !data.user ? null : data.user.id;
  },
  download: async (token, path) => {
    // Download *as the user* so Storage RLS applies on top of our own path check.
    const sb = createClient(supabaseUrl(), publishableKey(), {
      auth: { persistSession: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await sb.storage.from('videos').download(path);
    if (error || !data) throw new Error(error?.message ?? 'download failed');
    return new Uint8Array(await data.arrayBuffer());
  },
  decodeAudio: ffmpegToPcm,
};

export const shareDeps = (): ShareDeps => {
  // Share viewers are anonymous, so this one path uses the secret key, scoped to a single token lookup.
  const admin = createClient(supabaseUrl(), env('SUPABASE_SECRET_KEY'), { auth: { persistSession: false } });
  return {
    findShared: async (token) => {
      const { data, error } = await admin.from('matches').select('id,user_id,data').eq('share_token', token).eq('deleted', false).maybeSingle();
      if (error || !data) return null;
      const { video, coachCopy } = data.data as { video?: unknown; coachCopy?: unknown };
      return { folder: `${data.user_id}/${data.id}`, segments: Array.isArray(video) ? (video as { index: number; offset: number; duration?: number; remotePath?: string }[]) : [], coachCopy };
    },
    signUrls: async (paths, expires) => {
      const { data, error } = await admin.storage.from('videos').createSignedUrls(paths, expires);
      if (error || !data) throw new Error(error?.message ?? 'Could not sign the video.');
      const byPath = new Map(data.map((d) => [d.path, d.error ? null : d.signedUrl]));
      return paths.map((p) => byPath.get(p) ?? null);
    },
  };
};
