/**
 * Times the review player in the real web build: how long from pressing a button until the right
 * video frame is on screen.
 *
 *   npm run build:web
 *   node scripts/bench-review.mjs <folder with part0..part3.webm> [dist folder] [--remote]
 *
 * --remote streams the parts over a slowed connection (120 ms per request, 20 Mbit/s), which is
 * what a coach opening a share link gets. Without it the parts are read from the device.
 *
 * The clips are any four 60 s videos with different file sizes (that's how parts are told apart).
 * Make them with ffmpeg; they are never committed. See docs/PLAYBACK.md.
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from '@playwright/test';

const remote = process.argv.includes('--remote');
const [clipDir, distArg = 'dist'] = process.argv.slice(2).filter((a) => a !== '--remote');
if (!clipDir) throw new Error('Usage: node scripts/bench-review.mjs <clip folder> [dist folder]');
const dist = resolve(distArg);
/** Time spent watching between jumps: enough to recognise a point and decide to skip it. */
const DWELL_MS = 1000;
const PARTS = [0, 1, 2, 3].map((i) => join(resolve(clipDir), `part${i}.webm`));
const PART_SEC = 60;
/** How long before a point a jump lands (LEAD_SEC in ReviewPlayer). Set BENCH_LEAD=0.5 for builds before the scrubber. */
const LEAD = Number(process.env.BENCH_LEAD ?? 1);
/** Point 5 runs across the boundary between parts 0 and 1, for the gap measurement. */
const STARTS = [5, 17, 29, 41, 55, 72, 84, 96, 108, 125, 137, 149, 161, 173, 185, 197, 209, 221];
const points = STARTS.map((s, i) => ({ id: `p${i}`, winner: i % 3 ? 'me' : 'opp', startT: s, endT: s + (s === 55 ? 11 : 6) }));

const LATENCY_MS = 120;
const BYTES_PER_SEC = 20e6 / 8;
const CHUNK = 32 * 1024;

/** Cloud-storage stand-in: byte ranges, a delay before the first byte, and limited bandwidth. */
async function serveSlowly(req, res, file) {
  const size = statSync(file).size;
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
  const start = m ? Number(m[1]) : 0;
  const end = m && m[2] ? Number(m[2]) : size - 1;
  await sleep(LATENCY_MS);
  res.writeHead(m ? 206 : 200, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': end - start + 1, ...(m ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
  const paced = async function* () {
    const from = performance.now();
    let sent = 0;
    for await (const chunk of createReadStream(file, { start, end, highWaterMark: CHUNK })) {
      yield chunk;
      sent += chunk.length;
      const ahead = (sent / BYTES_PER_SEC) * 1000 - (performance.now() - from);
      if (ahead > 0) await sleep(ahead);
    }
  };
  Readable.from(paced()).on('error', () => res.destroy()).pipe(res);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webm': 'video/webm' };
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  const clip = /^\/__clip\/(\d)$/.exec(path);
  const slow = /^\/__remote\/(\d)$/.exec(path);
  if (slow) {
    serveSlowly(req, res, PARTS[Number(slow[1])]).catch(() => res.destroy());
    return;
  }
  const wanted = join(dist, path);
  const file = clip ? PARTS[Number(clip[1])] : wanted.startsWith(dist) && existsSync(wanted) && statSync(wanted).isFile() ? wanted : join(dist, 'index.html');
  res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;

const browser = await chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required'] });
browser.on('disconnected', () => console.error('browser disconnected'));
const page = await browser.newPage({ viewport: { width: 412, height: 900 } });
const sizes = PARTS.map((p) => readFileSync(p).length);

page.on('crash', () => console.error('page crashed'));
await page.addInitScript((partSizes) => {
  // Tell parts apart by file size, and log every frame the browser actually presents.
  const partOf = new Map();
  const make = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b) => {
    const url = make(b);
    partOf.set(url, partSizes.indexOf(b.size));
    return url;
  };
  const partFor = (src) => partOf.get(src) ?? Number(/__remote\/(\d)/.exec(src)?.[1] ?? -1);
  window.__frames = [];
  const watched = new WeakSet();
  const visible = (el) => {
    for (let n = el; n instanceof Element; n = n.parentElement) if (Number(getComputedStyle(n).opacity) < 0.5) return false;
    return true;
  };
  window.__visible = () => [...document.querySelectorAll('video')].filter(visible).map((v) => ({ part: partFor(v.currentSrc), t: v.currentTime, ready: v.readyState >= 2 && !v.seeking }))[0];
  const watch = (v) => {
    watched.add(v);
    const onFrame = (_now, meta) => {
      if (visible(v)) window.__frames.push({ at: performance.now(), part: partFor(v.currentSrc), t: meta.mediaTime });
      v.requestVideoFrameCallback(onFrame);
    };
    v.requestVideoFrameCallback(onFrame);
  };
  const scan = () => {
    document.querySelectorAll('video').forEach((v) => !watched.has(v) && watch(v));
    requestAnimationFrame(scan);
  };
  scan();
}, sizes);

await page.goto(base);
await page.evaluate(
  async ({ pts, partSec, isRemote }) => {
    const db = await new Promise((ok, no) => {
      const r = indexedDB.open('seam-video', 1);
      r.onupgradeneeded = () => ['segments', 'chunks'].forEach((s) => r.result.objectStoreNames.contains(s) || r.result.createObjectStore(s));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    const video = [];
    for (let i = 0; i < 4; i++) {
      const blob = await (await fetch(`/__clip/${i}`)).blob();
      await new Promise((ok, no) => {
        const t = db.transaction('segments', 'readwrite');
        t.objectStore('segments').put(new Blob([blob], { type: 'video/webm' }), `bench/${i}`);
        t.oncomplete = ok;
        t.onerror = () => no(t.error);
      });
      video.push({ index: i, uri: isRemote ? `${location.origin}/__remote/${i}` : `idb://bench/${i}`, offset: i * partSec, duration: partSec });
    }
    db.close();
    const now = new Date().toISOString();
    const match = {
      id: 'bench', kind: 'singles', myName: 'Me', opponentName: 'Alex', firstServer: 'me', status: 'finished', createdAt: now, updatedAt: now, comments: [], points: pts, video,
      format: { bestOf: 3, gamesPerSet: 6, noAd: false, tiebreakPoints: 7, finalSet: 'tiebreak', matchTiebreakPoints: 10 },
    };
    const saved = JSON.parse(localStorage.getItem('seam-store-v1') ?? '{"state":{},"version":1}');
    localStorage.setItem('seam-store-v1', JSON.stringify({ ...saved, state: { ...saved.state, matches: { bench: match } } }));
  },
  { pts: points, partSec: PART_SEC, isRemote: remote },
);

const open = async () => {
  await page.goto(`${base}/match/bench/review`);
  await page.getByRole('button', { name: 'Next point', exact: true }).waitFor({ timeout: 10000 });
  await page.waitForFunction(() => window.__visible()?.ready, null, { timeout: 20000 });
  await page.waitForTimeout(800);
};
/** Press a button in the page; resolve with ms until a frame from `want` (match time) is presented. */
const timeTo = (want) =>
  page.evaluate(
    ({ want, partSec }) =>
      new Promise((done) => {
        const from = performance.now();
        const part = Math.floor(want / partSec);
        document.querySelector('[aria-label="Next point"]').click();
        const poll = () => {
          const right = (f) => f.part === part && Math.abs(f.t - (want - part * partSec)) < 0.45;
          const hit = window.__frames.find((f) => f.at >= from && right(f));
          // A preloaded frame is already drawn when it is swapped in, so it raises no frame event.
          const shown = window.__visible();
          if (hit) done(hit.at - from);
          else if (shown?.ready && right(shown)) done(performance.now() - from);
          else if (performance.now() - from > 3000) done(null);
          else requestAnimationFrame(poll);
        };
        poll();
      }),
    { want, partSec: PART_SEC },
  );
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const summary = (xs) => {
  const ok = xs.filter((x) => x !== null);
  return { jumps: xs.length, missed: xs.length - ok.length, medianMs: ok.length ? Math.round(median(ok)) : null, worstMs: ok.length ? Math.round(Math.max(...ok)) : null };
};

await open();
const startedByItself = await page.evaluate(() => {
  const v = [...document.querySelectorAll('video')];
  return v.some((x) => !x.paused);
});
const same = [];
const across = [];
let drifted = 0;
let at = 0;
for (let round = 0; round < 2; round++) {
  await open();
  at = 0;
  for (const s of STARTS) {
    const want = s - LEAD;
    const ms = await timeTo(want);
    (Math.floor(want / PART_SEC) === Math.floor(at / PART_SEC) ? same : across).push(ms);
    at = want;
    await page.waitForTimeout(DWELL_MS);
    // Still playing from where it landed? (A reloaded video starts again from 0.)
    const v = await page.evaluate(() => window.__visible());
    const t = v ? v.part * PART_SEC + v.t : -1;
    if (t < want + 0.3 || t > want + DWELL_MS / 1000 + 1) drifted++;
  }
}

// Twelve quick presses: does it end on the point asked for?
const rapid = [];
const rapidAt = [];
for (let round = 0; round < 3; round++) {
  await open();
  await page.evaluate(async () => {
    for (let i = 0; i < 12; i++) {
      document.querySelector('[aria-label="Next point"]').click();
      await new Promise((r) => setTimeout(r, 60));
    }
  });
  await page.waitForTimeout(800);
  const v = await page.evaluate(() => window.__visible());
  const t = v ? v.part * PART_SEC + v.t : -1;
  rapidAt.push(Number(t.toFixed(1)));
  rapid.push(t >= STARTS[11] - 1 && t < STARTS[11] + 4);
}

// Play across the boundary between two parts: the longest time without a new frame.
await open();
for (let i = 0; i < 5; i++) {
  await timeTo(STARTS[i] - LEAD);
  await page.waitForTimeout(300);
}
await page.waitForTimeout(8000);
const gap = await page.evaluate(() => {
  const f = window.__frames;
  const last = f.findLastIndex((x) => x.part === 0);
  // Until the picture moves again, not just until the first still frame.
  const moving = f.find((x, k) => k > last && x.part === 1 && x.t > 0.02);
  return last < 0 || !moving ? null : Math.round(moving.at - f[last].at);
});

console.log(JSON.stringify({ dist: distArg, source: remote ? 'remote' : 'device', startedByItself, samePart: summary(same), otherPart: summary(across), driftedAfterLanding: drifted, rapidLandedRight: `${rapid.filter(Boolean).length}/3`, rapidAt, rapidWant: STARTS[11] - LEAD, boundaryGapMs: gap }, null, 2));
await browser.close();
server.close();
