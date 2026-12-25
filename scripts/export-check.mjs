/**
 * Test clips and measurements for exported videos, shared by the browser tests (e2e/export.spec.ts)
 * and the phone renderer's check (modules/seam-export/checks/run.mjs).
 *
 * Every clip flashes white and beeps for 0.1 s at each whole second, and has a red block in the top
 * left corner, so an export shows whether cuts, sync and orientation are right.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';

const run = (args) => execFileSync(ffmpeg, ['-v', 'error', '-y', ...args], { maxBuffer: 1 << 28 });
const FLASH = 0.1;

/** `sideways`: stored turned, with a rotation note, the way phones save portrait video. */
export function makeClip(file, { seconds = 5, width = 1280, height = 720, sideways = false, codec = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'], fps = 30 } = {}) {
  const picture = `color=c=0x204060:s=${width}x${height}:r=${fps}:d=${seconds},drawbox=0:0:iw/4:ih/4:red:fill,drawbox=iw/2:0:iw/2:ih:white:fill:enable='lt(mod(t+0.001,1),${FLASH})'`;
  const sound = `aevalsrc='if(lt(mod(t,1),${FLASH}),0.5*sin(2*PI*1000*t),0)':s=44100:d=${seconds}`;
  const first = sideways ? `${file}.stored.mp4` : file;
  run(['-f', 'lavfi', '-i', picture + (sideways ? ',transpose=2' : ''), '-f', 'lavfi', '-i', sound, ...codec, '-c:a', 'aac', '-shortest', first]);
  if (sideways) run(['-display_rotation', '-90', '-i', first, '-c', 'copy', file]);
  return file;
}

export function describe(file) {
  const text = spawnSync(ffmpeg, ['-i', file, '-map', '0:v', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(text) ?? [];
  const [, width, height] = /Video: .*? (\d{3,5})x(\d{3,5})/.exec(text) ?? [];
  return {
    text,
    seconds: Number(h) * 3600 + Number(m) * 60 + Number(s),
    frames: Number([...text.matchAll(/frame=\s*(\d+)/g)].pop()?.[1]),
    width: Number(width),
    height: Number(height),
    codecs: [/Video: (\w+)/.exec(text)?.[1], /Audio: (\w+)/.exec(text)?.[1]],
  };
}

/** Average [r, g, b] of a box ("w:h:x:y") at `t` seconds. */
export const colour = (file, t, box) => [...run(['-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=${box},scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];

const risingEdges = (values, step) => {
  const limit = (Math.max(...values) + Math.min(...values)) / 2;
  return values.flatMap((v, i) => (v > limit && (i === 0 || values[i - 1] <= limit) ? [Math.round(i * step * 1000) / 1000] : []));
};

/** When the picture flashes, seconds. `box` must lie inside the part that flashes. */
export const flashes = (file, box, fps = 30) => risingEdges([...run(['-i', file, '-vf', `crop=${box},scale=1:1:flags=area,format=gray`, '-f', 'rawvideo', '-'])], 1 / fps);

/** When the sound beeps, seconds. */
export function beeps(file) {
  const raw = run(['-i', file, '-ac', '1', '-ar', '8000', '-f', 's16le', '-']);
  const pcm = new Int16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
  const window = 80;
  const loud = Array.from({ length: Math.floor(pcm.length / window) }, (_, i) => pcm.subarray(i * window, (i + 1) * window).reduce((s, v) => s + Math.abs(v), 0));
  return risingEdges(loud, window / 8000);
}

export const worstGap = (a, b) => (a.length === b.length ? Math.max(0, ...a.map((x, i) => Math.abs(x - b[i]))) : Infinity);
