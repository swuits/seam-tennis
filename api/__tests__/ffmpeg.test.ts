/** @jest-environment node */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ffmpeg from 'ffmpeg-static';
import { ffmpegArgs } from '../_lib/deps';

const bin = ffmpeg as unknown as string;
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'seam-test-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const run = (args: string[]) => spawnSync(bin, args, { maxBuffer: 50_000_000 });

test('reads a real video, refuses a playlist that points at another file on the server', () => {
  const video = join(dir, 'segment');
  expect(run(['-f', 'lavfi', '-i', 'sine=duration=1', '-f', 'mp4', video]).status).toBe(0);
  expect(run(ffmpegArgs(video, 16000)).stdout.length).toBeGreaterThan(50_000);

  const playlist = join(dir, 'playlist');
  for (const text of [`ffconcat version 1.0\nfile ${video}\n`, `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nfile://${video}\n#EXT-X-ENDLIST\n`]) {
    writeFileSync(playlist, text);
    const r = run(ffmpegArgs(playlist, 16000));
    expect(r.status).not.toBe(0);
    expect(r.stdout.length).toBe(0);
  }
});
