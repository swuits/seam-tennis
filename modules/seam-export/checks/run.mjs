/**
 * Runs the phone renderer on this Mac against real files and measures the result.
 *   node modules/seam-export/checks/run.mjs
 * Needs Apple's command line tools. It can't prove the iPhone's encoder behaves the same.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beeps, colour, describe, flashes, makeClip, worstGap } from '../../../scripts/export-check.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(path.join(os.tmpdir(), 'seam-export-'));
const at = (name) => path.join(dir, name);
const results = [];
const check = (name, ok, seen) => {
  results.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `  → ${JSON.stringify(seen)}`}`);
};
const cut = (part, from, to, more = {}) => ({ part, from, to, focus: [{ t: 0, x: 0.5 }], ...more });
const plan = (cuts, more = {}) => ({
  width: 1080, height: 1920, fps: 30, bitrate: 8_000_000, frame: 'fit', captionStyle: { centerY: 330, titleSize: 68, detailSize: 38 },
  duration: cuts.reduce((s, c) => s + c.to - c.from, 0), cuts, ...more,
});
const render = (name, p, files, env = {}) => {
  writeFileSync(at(`${name}.json`), JSON.stringify(p));
  const started = Date.now();
  const r = spawnSync(at('main'), [at(`${name}.json`), at(`${name}.mp4`), ...files], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, ...env } });
  const out = (r.stdout + r.stderr).trim();
  if (r.status !== 0 && !['missing', 'cancel'].includes(name)) console.log(`     ${name}: ${out || r.signal}`);
  return { file: at(`${name}.mp4`), out, code: r.status, ms: Date.now() - started };
};
const safely = (measure) => {
  try {
    return measure();
  } catch {
    return [NaN, NaN, NaN];
  }
};
const isRed = ([r, g, b]) => r > 150 && g < 90 && b < 90;

try {
  const swift = ['RenderPlan', 'CaptionImage', 'Exporter'].map((f) => path.join(here, '../ios', `${f}.swift`));
  execFileSync('swiftc', ['-O', '-suppress-warnings', '-o', at('main'), ...swift, path.join(here, 'main.swift')], { stdio: 'inherit' });
  const wide = makeClip(at('wide.mp4'));
  const small = makeClip(at('small.mp4'), { width: 640, height: 360, fps: 60 });
  const tall = makeClip(at('tall.mp4'), { width: 720, height: 1280, sideways: true });
  const hdr = makeClip(at('hdr.mp4'), { codec: ['-c:v', 'libx265', '-pix_fmt', 'yuv420p10le', '-tag:v', 'hvc1', '-x265-params', 'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc'] });

  {
    const r = render('two-parts', plan([cut(0, 1.5, 4.5), cut(1, 0.5, 2.5)]), [wide, small]);
    const d = describe(r.file);
    check('H.264 and AAC at 1080×1920', d.width === 1080 && d.height === 1920 && d.codecs.join() === 'h264,aac', d);
    check('exact length', d.frames === 150 && Math.abs(d.seconds - 5) < 0.06, [d.frames, d.seconds]);
    const [seen, heard] = [flashes(r.file, '200:100:800:900'), beeps(r.file)];
    const want = [0.5, 1.5, 2.5, 3.5, 4.5];
    check('cuts show the right moments (within a frame)', worstGap(seen, want) <= 0.034, seen);
    check('sound stays with the picture (within 40 ms)', worstGap(heard, seen) <= 0.04, { heard, seen });
    check('the right way up, bars above', isRed(colour(r.file, 1, '100:50:20:680')) && Math.max(...colour(r.file, 1, '900:300:90:100')) < 30, colour(r.file, 1, '100:50:20:680'));
  }
  {
    const [before, after] = [colour(wide, 1.8, '200:100:300:400'), colour(at('two-parts.mp4'), 0.3, '168:84:253:1000')];
    check('colours are unchanged (within 6 of 255)', Math.max(...before.map((v, i) => Math.abs(v - after[i]))) <= 6, { before, after });
  }
  {
    const r = render('sideways', plan([cut(0, 0.2, 1.2)]), [tall]);
    check('a sideways phone recording is turned upright', isRed(colour(r.file, 0.4, '100:100:20:20')) && !isRed(colour(r.file, 0.4, '100:100:20:1780')), [colour(r.file, 0.4, '100:100:20:20'), r.out]);
  }
  {
    const path0 = [{ t: 0, x: 0 }, { t: 2, x: 1 }];
    const r = render('follow', plan([cut(0, 0.2, 2.2, { focus: path0 })], { frame: 'fill' }), [wide]);
    check('following pans from the left edge to the right', isRed(colour(r.file, 0, '100:100:20:20')) && !isRed(colour(r.file, 1.7, '100:100:20:20')), [colour(r.file, 0, '100:100:20:20'), colour(r.file, 1.7, '100:100:20:20')]);
  }
  {
    const caption = { title: 'Match point · Ace', detail: 'A very long name indeed v Someone with an even longer name · 6-4 5-4 40-30' };
    const r = render('caption', plan([cut(0, 0.2, 1.2, { caption })]), [wide]);
    const inside = colour(r.file, 0.4, '500:90:290:285');
    check('the caption is drawn, and fits', Math.max(...inside) > 30 && Math.max(...colour(r.file, 0.4, '40:200:0:230')) < 20, inside);
    if (process.env.KEEP) execFileSync('cp', [r.file, process.env.KEEP]);
  }
  {
    const r = render('from-hdr', plan([cut(0, 0.2, 1.2)]), [hdr]);
    const c = safely(() => colour(r.file, 0.4, '100:50:400:1000'));
    check('an HDR recording comes out as a normal picture', r.code === 0 && c[2] > c[0] && Math.max(...c) > 40 && Math.max(...c) < 200, [c, r.out]);
  }
  {
    const r = render('missing', plan([cut(4, 0, 1)]), [wide]);
    check('a missing part is a clear error and leaves no file', r.code === 1 && /part 5/.test(r.out) && !existsSync(r.file), r);
  }
  {
    const r = render('cancel', plan(Array.from({ length: 40 }, () => cut(0, 0, 5))), [wide], { CANCEL_AFTER: '0.5' });
    check('cancelling stops quickly and leaves no file', r.code === 1 && r.ms < 5000 && !existsSync(r.file), r);
  }
  {
    const r = render('speed', plan(Array.from({ length: 12 }, () => cut(0, 0, 5)), { frame: 'fill' }), [wide]);
    const d = describe(r.file);
    check('a full minute stays in sync', worstGap(beeps(r.file), flashes(r.file, '300:300:760:1200')) <= 0.04, [beeps(r.file).length, flashes(r.file, '300:300:760:1200').length]);
    console.log(`     60 s of video took ${(r.ms / 1000).toFixed(1)} s on this Mac, ${(statSync(r.file).size / 1e6).toFixed(0)} MB, ${d.frames} frames`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`${results.filter(Boolean).length} of ${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
