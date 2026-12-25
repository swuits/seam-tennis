/**
 * Screenshots every screen of the web build with realistic demo data, for design review
 * and the docs. Usage:
 *   npm run build:web && node scripts/screens.mjs <label> [--dark]
 * Output: docs/screens/<label>/<screen>.png (390×844 @2x, iPhone-sized).
 */
import { chromium } from '@playwright/test';
import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import ffmpeg from 'ffmpeg-static';
import sharp from 'sharp';
import { checkoutPort } from './checkout-port.mjs';

const label = process.argv[2] ?? 'current';
const dark = process.argv.includes('--dark');
// Light and dark can run side by side, next to this checkout's e2e server.
const PORT = checkoutPort(process.cwd()) + (dark ? 2000 : 1000);
/** A folder name under docs/screens, or a full path. */
const out = path.resolve('docs/screens', `${label}${dark ? '-dark' : ''}`);
mkdirSync(out, { recursive: true });

// Deterministic PRNG so every run produces the same demo match.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Game-by-game points (each game won 4–k), so matches reach a real result. */
function points(games, myBias) {
  const outcomes = ['winner', 'unforcedError', 'forcedError', 'ace', 'doubleFault', 'other'];
  const strokes = ['forehand', 'backhand', 'volley', 'serve', 'return', 'overhead'];
  let t = 12;
  const out = [];
  for (let g = 0; g < games; g++) {
    const gw = rnd() < myBias ? 'me' : 'opp';
    const gl = gw === 'me' ? 'opp' : 'me';
    const lost = Math.floor(rnd() * 3);
    const seq = [...Array(lost).fill(gl), ...Array(3).fill(gw)].sort(() => rnd() - 0.5).concat(gw);
    for (const winner of seq) {
      const rally = 1 + Math.floor(rnd() * 9);
      const startT = t;
      t += 6 + rally * 1.6 + rnd() * 18;
      out.push({
        id: `p${out.length}`, winner, startT, endT: startT + 4 + rally * 1.4,
        serve: rnd() < 0.62 ? 'first' : rnd() < 0.85 ? 'second' : 'double',
        outcome: outcomes[Math.floor(rnd() * outcomes.length)], stroke: strokes[Math.floor(rnd() * strokes.length)], rallyLength: rally,
      });
    }
  }
  return out;
}

const day = (d) => new Date(Date.now() - d * 86400000).toISOString();
const FORMAT = { bestOf: 3, gamesPerSet: 6, noAd: false, tiebreakPoints: 7, finalSet: 'tiebreak', matchTiebreakPoints: 10 };
const match = (id, opp, oppId, d, bias, n, status, extra = {}) => ({
  id, kind: 'singles', myName: 'Sam', opponentId: oppId, opponentName: opp, format: FORMAT, firstServer: 'me',
  points: points(n, bias), status, createdAt: day(d), updatedAt: day(d), location: 'Court 3', surface: 'hard', conditions: { tempC: 18, windKmh: 14, windDeg: 225, code: 2, at: day(d) },
  video: [], comments: [], ...extra,
});

const state = {
  settings: { myName: 'Sam', theme: dark ? 'dark' : 'light', onboarded: true },
  opponents: {
    o1: { id: 'o1', name: 'Carlos', createdAt: day(30) },
    o2: { id: 'o2', name: 'Jannik', createdAt: day(20) },
    o3: { id: 'o3', name: 'Dad', createdAt: day(10) },
    o4: { id: 'o4', name: 'Venus', createdAt: day(12) },
    o5: { id: 'o5', name: 'Alexander', createdAt: day(16) },
  },
  matches: {
    m1: match('m1', 'Carlos', 'o1', 1, 0.62, 40, 'finished', { surface: 'clay', location: 'Club courts' }),
    m2: match('m2', 'Jannik', 'o2', 4, 0.4, 40, 'finished', { surface: 'hard' }),
    m3: match('m3', 'Dad', 'o3', 9, 0.75, 40, 'finished', { surface: 'grass' }),
    m4: match('m4', 'Carlos', 'o1', 0, 0.55, 7, 'live', { surface: 'clay' }),
    m5: match('m5', 'Venus', 'o4', 12, 0.55, 40, 'finished', { surface: 'indoor', location: 'Riverside dome' }),
    m6: match('m6', 'Alexander', 'o5', 16, 0.5, 40, 'finished', { surface: 'clay', location: undefined }),
    m7: match('m7', 'Jannik', 'o2', 24, 0.65, 40, 'finished', { surface: 'grass', location: 'Queens Road' }),
  },
  sessions: {
    s1: {
      id: 's1', title: 'Serve + return', startedAt: day(2), endedAt: day(2), updatedAt: day(2), video: [],
      drills: [
        { id: 'd1', name: 'First serves — deuce side', kind: 'serve', target: 0.65, attempts: Array.from({ length: 40 }, () => ({ ok: rnd() < 0.62 })) },
        { id: 'd2', name: 'Crosscourt backhands', kind: 'groundstroke', target: 0.7, attempts: Array.from({ length: 30 }, () => ({ ok: rnd() < 0.74 })) },
      ],
    },
  },
};

/** A drawn court, seen from behind the baseline, as the fake camera's picture (Chromium reads Y4M). */
async function courtCamera(dir) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">
    <rect width="1280" height="720" fill="#2F6B57"/><rect width="1280" height="150" fill="#1C3A30"/>
    <path d="M410 190H870L1190 680H90Z" fill="#2E5EAA"/>
    <g stroke="#fff" stroke-width="6" fill="none"><path d="M410 190H870L1190 680H90Z"/>
    <path d="M467 190L227 680M813 190L1053 680M426 275H854M331 468H949M640 275V468" stroke-width="5"/></g>
    <rect x="330" y="300" width="620" height="44" fill="#0E0F12" opacity=".55"/>
    <rect x="330" y="296" width="620" height="7" fill="#fff"/></svg>`;
  const png = path.join(dir, 'court.png');
  const y4m = path.join(dir, 'court.y4m');
  await sharp(Buffer.from(svg)).png().toFile(png);
  execFileSync(ffmpeg, ['-loglevel', 'error', '-loop', '1', '-i', png, '-t', '1', '-r', '10', '-pix_fmt', 'yuv420p', y4m]);
  return y4m;
}

/** The fake camera sometimes takes a few seconds to deliver a picture that isn't black. */
const cameraPicture = (page) =>
  page.waitForFunction(() => {
    const video = document.querySelector('video');
    if (!video?.videoWidth) return false;
    const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d');
    c.drawImage(video, 0, 0, 8, 8);
    return c.getImageData(4, 6, 1, 1).data[2] > 60;
  }, null, { timeout: 15_000, polling: 200 });

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(`serve exited; is port ${PORT} already in use?`);
    if (await fetch(`http://localhost:${PORT}/`).then((r) => r.ok, () => false)) return;
    await sleep(100);
  }
  throw new Error('the web build did not start serving within 10 s');
}

const tmp = mkdtempSync(path.join(tmpdir(), 'seam-screens-'));
const server = spawn(process.execPath, ['node_modules/serve/build/main.js', 'dist', '-l', String(PORT), '-s', '--no-port-switching'], { stdio: 'ignore' });
let browser;
try {
  const camera = await courtCamera(tmp);
  await waitForServer();
  browser = await chromium.launch({
    channel: 'chromium',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${camera}`],
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: dark ? 'dark' : 'light', permissions: ['camera', 'microphone'] });
  const page = await ctx.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await page.evaluate((s) => {
    const raw = JSON.parse(localStorage.getItem('seam-store-v1') || '{"state":{},"version":1}');
    raw.state = { ...raw.state, ...s, settings: { ...(raw.state.settings ?? {}), ...s.settings } };
    localStorage.setItem('seam-store-v1', JSON.stringify(raw));
  }, state);
  const shots = [
    ['01-home', '/'],
    ['02-matches', '/matches'],
    ['03-practice', '/practice'],
    ['04-you', '/profile'],
    ['05-new-match', '/match/new'],
    ['06-live', '/match/m4/live'],
    ['07-match-summary', '/match/m1'],
    ['08-opponent', '/opponent/o1'],
    ['09-practice-session', '/practice/s1'],
    ['10-settings', '/settings'],
    ['11-sign-in', '/auth'],
  ];
  const shoot = async (page, name, path) => {
    await page.goto(`http://localhost:${PORT}${path}`);
    await page.waitForTimeout(3600); // Entrances and rolling numbers have settled.
    if (name === '06-live') await cameraPicture(page);
    await page.screenshot({ path: `${out}/${name}.png` });
    // React Native Web scrolls inside a container, not the page: scroll it and keep shooting.
    for (let k = 2; k <= 4; k++) {
      const moved = await page.evaluate(() => {
        const el = [...document.querySelectorAll('div')].find((d) => d.scrollHeight > d.clientHeight + 40 && ['auto', 'scroll'].includes(getComputedStyle(d).overflowY));
        if (!el || el.scrollTop + el.clientHeight >= el.scrollHeight - 4) return false;
        el.scrollTop += el.clientHeight - 120;
        return true;
      });
      if (!moved) break;
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${out}/${name}-${k}.png` });
    }
  };
  const welcome = async (page) => {
    await page.goto(`http://localhost:${PORT}/welcome`);
    const steps = [['12-welcome'], ['13-welcome-name', 'welcome-start'], ['14-welcome-placement', 'welcome-named'], ['15-welcome-point', 'welcome-placed']];
    for (const [name, button] of steps) {
      if (button) await page.getByTestId(button).click();
      await page.waitForTimeout(2300);
      await page.screenshot({ path: `${out}/${name}.png` });
    }
  };
  // A few pages at a time: quick, without starving the machine that draws them.
  const jobs = [...shots.map(([name, path]) => (p) => shoot(p, name, path)), welcome];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      const own = await ctx.newPage();
      for (let job = jobs.shift(); job; job = jobs.shift()) await job(own);
    }),
  );
  console.log(`saved ${shots.length + 4} screens to ${out}`);
} finally {
  await browser?.close();
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
}
