/** Match analysis, trends and explanations, for a seeded player with a known weakness. */
import { AxeBuilder } from '@axe-core/playwright';
import { expect, Page, test } from '@playwright/test';
import { applyPoint, currentServer, initialState } from '../src/domain/scoring';
import { DEFAULT_FORMAT, Match, Point, Side } from '../src/domain/types';

const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const MATCHES = 8;

/** A tagged, filmed match by a player who misses a lot of second serves and wins short points. */
function demoMatch(k: number) {
  const rnd = random(k * 97 + 5);
  const points: Point[] = [];
  const bounces: object[] = [];
  const shots: object[] = [];
  let state = initialState(DEFAULT_FORMAT, 'me');
  let meNear = true;
  let t = 5;
  while (!state.winner) {
    const server = currentServer(state);
    const near = (server === 'me') === meNear;
    const deuce = (state.game.me + state.game.opp) % 2 === 0;
    const first = rnd() < (server === 'me' ? 0.5 : 0.62);
    const double = !first && rnd() < (server === 'me' ? 0.3 : 0.06);
    const rally = double ? 1 : 1 + Math.floor(rnd() * 9);
    const mine = double ? server !== 'me' : rnd() < (rally <= 4 ? 0.62 : 0.42);
    const winner: Side = mine ? 'me' : 'opp';
    const x = rnd();
    points.push({
      id: `p${k}-${points.length}`, winner, startT: t, endT: t + 2 + rally * 1.4, rallyLength: rally, autoDetected: true,
      serve: double ? 'double' : first ? 'first' : 'second',
      outcome: double ? 'doubleFault' : x < 0.3 ? 'winner' : x < 0.6 ? 'forcedError' : 'unforcedError',
    });
    for (let i = 0; i < rally; i++) {
      const byNear = (i % 2 === 0) === near;
      const across = i === 0 ? (deuce ? -1 : 1) * (0.4 + rnd() * 3.2) : (rnd() - 0.5) * 7.6;
      const depth = i === 0 ? 4 + rnd() * 2.2 : 6 + rnd() * 6.4;
      const at = t + 0.6 + i * 1.4;
      shots.push({ t: at - 0.6, side: byNear ? 'near' : 'far' });
      bounces.push({ t: at, img: [0.5, 0.5], court: [(byNear ? 1 : -1) * across, (byNear ? -1 : 1) * depth], rallyCall: 'in', marginM: 1, speed: { kmh: i === 0 ? 135 + rnd() * 25 : 75 + rnd() * 30, hitT: at - 0.6, distanceM: i === 0 ? 18 : 20 } });
    }
    t += 25 + rally * 1.4;
    state = applyPoint(state, DEFAULT_FORMAT, winner);
    if (state.changeEnds) meNear = !meNear;
  }
  const when = new Date(Date.UTC(2026, 10, 1 + k * 5)).toISOString();
  const match: Match = {
    id: `m${k}`, kind: 'singles', myName: 'Sam', opponentName: 'Alex', opponentId: 'o1', format: DEFAULT_FORMAT, firstServer: 'me', points,
    status: 'finished', createdAt: when, updatedAt: when, video: [{ index: 0, uri: 'idb://none', offset: 0, duration: t }], comments: [],
  };
  const vision = { status: 'done', progress: 1, result: { version: 1, court: null, ball: [], bounces, hits: [], shots, players: [], stats: {} } };
  return { match, vision };
}

async function seed(page: Page, count = MATCHES, settings = {}): Promise<void> {
  const demos = Array.from({ length: count }, (_, k) => demoMatch(k));
  const state = {
    matches: Object.fromEntries(demos.map((d) => [d.match.id, d.match])),
    vision: Object.fromEntries(demos.map((d) => [d.match.id, d.vision])),
    opponents: { o1: { id: 'o1', name: 'Alex', createdAt: '2026-11-01T00:00:00Z' } },
    settings: { myName: 'Sam', ...settings },
  };
  await page.goto('/');
  await page.evaluate((s) => localStorage.setItem('seam-store-v1', JSON.stringify({ state: s, version: 1 })), state);
}

async function noSeriousViolations(page: Page): Promise<void> {
  await page.waitForTimeout(1500); // entrance animations: axe would measure half-faded text
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
}

test('match page leads to the analysis; numbers explain themselves', async ({ page }) => {
  await seed(page);
  await page.goto('/match/m0');
  await page.getByRole('button', { name: /^Aces: Sam/ }).click();
  await expect(page.getByText('Only the server can hit one', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Open match analysis' }).click();
  await expect(page.getByRole('heading', { name: 'Analysis vs Alex' })).toBeVisible();
  await expect(page.getByLabel(/^1–4 shots: \d+% \(\d+ of \d+\)/)).toBeVisible();
  await expect(page.getByText('How Sam lost points')).toBeVisible();
});

test('shots from the video are shown per player', async ({ page }) => {
  await seed(page);
  await page.goto('/analysis/m0');
  const typical = page.getByRole('button', { name: /^Typical serve: About 1[3-6]\d km\/h/ });
  await expect(typical).toBeVisible();
  await typical.click();
  await expect(page.getByText('A radar gun reads the speed off the racket', { exact: false })).toBeVisible();
  await page.getByRole('radio', { name: 'Alex' }).click();
  await expect(page.getByText('Where Alex’s shots landed')).toBeVisible();
});

test('a clear weakness becomes a takeaway, then a practice session', async ({ page }) => {
  await seed(page);
  await page.goto('/trends');
  await expect(page.getByRole('heading', { name: 'Double faults are giving points away' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^First serves in: / })).toBeVisible();
  await page.getByRole('button', { name: 'Set up this practice' }).click();
  await expect(page.getByRole('checkbox', { name: /^Second serves \(kick\)/ })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('checkbox', { name: /^Serve out wide/ })).toHaveAttribute('aria-checked', 'false');
});

test('opponent page shows what stands out against that player', async ({ page }) => {
  await seed(page);
  await page.goto('/opponent/o1');
  await expect(page.getByText('Takeaways against Alex')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Double faults are giving points away' })).toBeVisible();
});

test('with no matches, it says so instead of inventing advice', async ({ page }) => {
  await page.goto('/trends');
  await expect(page.getByText('Finish a match and Seam will start looking', { exact: false })).toBeVisible();
  await expect(page.getByText('Not recorded yet.').first()).toBeVisible();
});

for (const path of ['/analysis/m0', '/trends', '/match/m0', '/practice', '/opponent/o1']) {
  test(`no serious accessibility violations on ${path} with data`, async ({ page }) => {
    await seed(page);
    await page.goto(path);
    await noSeriousViolations(page);
  });
}

test('takeaway tags stay readable in dark and high contrast', async ({ page }) => {
  for (const settings of [{ theme: 'dark' }, { highContrast: true }]) {
    await seed(page, 4, settings);
    await page.goto('/analysis/m0');
    await noSeriousViolations(page);
  }
});
