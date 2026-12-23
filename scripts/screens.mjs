/**
 * Screenshots every screen of the web build with realistic demo data, for design review
 * and the docs. Usage:
 *   npm run build:web && node scripts/screens.mjs <label> [--dark]
 * Output: docs/screens/<label>/<screen>.png (390×844 @2x, iPhone-sized).
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const label = process.argv[2] ?? 'current';
const dark = process.argv.includes('--dark');
const PORT = 4175;
const out = `docs/screens/${label}${dark ? '-dark' : ''}`;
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
  id, kind: 'singles', myName: 'Austin', opponentId: oppId, opponentName: opp, format: FORMAT, firstServer: 'me',
  points: points(n, bias), status, createdAt: day(d), updatedAt: day(d), location: 'Court 3', surface: 'hard', conditions: { tempC: 18, windKmh: 14, windDeg: 225, code: 2, at: day(d) },
  video: [], comments: [], ...extra,
});

const state = {
  settings: { myName: 'Austin', theme: dark ? 'dark' : 'light', onboarded: true },
  opponents: {
    o1: { id: 'o1', name: 'Carlos', createdAt: day(30) },
    o2: { id: 'o2', name: 'Jannik', createdAt: day(20) },
    o3: { id: 'o3', name: 'Dad', createdAt: day(10) },
  },
  matches: {
    m1: match('m1', 'Carlos', 'o1', 1, 0.62, 40, 'finished', { surface: 'clay', location: 'Club courts' }),
    m2: match('m2', 'Jannik', 'o2', 4, 0.4, 40, 'finished', { surface: 'hard' }),
    m3: match('m3', 'Dad', 'o3', 9, 0.75, 40, 'finished', { surface: 'grass' }),
    m4: match('m4', 'Carlos', 'o1', 0, 0.55, 7, 'live'),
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

const server = spawn('npx', ['serve', 'dist', '-l', String(PORT), '-s'], { stdio: 'ignore' });
await sleep(2500);
const browser = await chromium.launch({ channel: 'chromium' });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: dark ? 'dark' : 'light' });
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
  for (const [name, path] of shots) {
    await page.goto(`http://localhost:${PORT}${path}`);
    await page.waitForTimeout(1400);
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
  }
  console.log(`saved ${shots.length} screens to ${out}`);
} finally {
  await browser.close();
  server.kill();
}
