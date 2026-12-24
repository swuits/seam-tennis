import path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from '@playwright/test';

interface SavedMatch {
  surface?: string;
  source?: string;
  status: string;
  video: { uri: string; duration?: number }[];
}

/** Matches as saved on the device: one `seam2:matches:<id>` entry each (src/store/recordStorage.ts). */
const savedMatches = (page: Page): Promise<SavedMatch[]> =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('seam2:matches:'))
      .map((k) => JSON.parse(localStorage.getItem(k) as string)),
  );

async function startMatch(page: Page, opponent = 'Alex'): Promise<void> {
  await page.goto('/');
  await page.getByTestId('start-match').click();
  await page.getByTestId('opponent-input').fill(opponent);
  await page.getByTestId('begin-match').click();
  await expect(page.getByTestId('point-me')).toBeVisible();
}

test('home renders the hero and primary actions', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Every point, kept.' })).toBeVisible();
  await expect(page.getByTestId('start-match')).toBeVisible();
});

test('opponent name is required', async ({ page }) => {
  await page.goto('/match/new');
  await page.getByTestId('begin-match').click();
  await expect(page.getByText('Who are you playing?')).toBeVisible();
});

test('scores a game, undoes, and shows stats after ending', async ({ page }) => {
  await startMatch(page);
  const board = page.getByTestId('scoreboard');
  for (let i = 0; i < 4; i++) await page.getByTestId('point-me').click();
  await expect(board).toHaveAttribute('aria-label', /Me 1\. Alex 0\./);

  await page.getByTestId('point-opp').click();
  await expect(board).toHaveAttribute('aria-label', /Game score 0 15/);
  await page.getByRole('button', { name: 'Undo last point' }).click();
  await expect(board).toHaveAttribute('aria-label', /Game score 0 0/);

  // Ending is hold-to-confirm: a quick tap does nothing, a 1.1 s hold ends the match.
  await page.getByRole('button', { name: 'End match' }).click();
  await expect(page.getByTestId('point-me')).toBeVisible();
  await page.getByRole('button', { name: 'End match' }).click({ delay: 1100 });
  await expect(page.getByRole('heading', { name: 'vs Alex' })).toBeVisible();
  await expect(page.getByLabel(/^Points won: Me 4, Alex 0/)).toBeVisible();

  // Fix a wrong call from the point list: the score recomputes.
  await page.getByRole('button', { name: /^Point 1, Me won/ }).click();
  await page.getByRole('button', { name: 'Give to Alex' }).click();
  await expect(page.getByRole('button', { name: /^Point 1, Alex won/ })).toBeVisible();
});

test('match persists across reloads (local-first)', async ({ page }) => {
  await startMatch(page, 'Jordan');
  await page.getByTestId('point-me').click();
  await page.reload();
  await page.goto('/matches');
  await expect(page.getByRole('button', { name: /against Jordan/ })).toBeVisible();
});

test('practice drill records makes and misses', async ({ page }) => {
  await page.goto('/practice');
  await page.getByRole('button', { name: 'Start practice' }).click();
  await page.getByRole('button', { name: 'Make', exact: true }).click();
  await page.getByRole('button', { name: 'Make', exact: true }).click();
  await page.getByRole('button', { name: 'Miss', exact: true }).click();
  await expect(page.getByLabel('2 of 3, 67 percent')).toBeVisible();
});

test('settings toggles high contrast', async ({ page }) => {
  await page.goto('/settings');
  const toggle = page.getByRole('switch', { name: 'High contrast' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
});

for (const path of ['/', '/matches', '/match/new', '/match/new?quick=1', '/match/import', '/practice', '/profile', '/settings']) {
  test(`no serious accessibility violations on ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    // Let staggered entrance animations finish: axe measures contrast of half-faded text otherwise.
    await page.waitForTimeout(2200);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.length} node(s)`)).toEqual([]);
  });
}

test('floating tab bar: tabs switch and the + menu grows into new-match actions', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Matches' }).click();
  await expect(page.getByRole('tab', { name: 'Matches' })).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('tab-new').click();
  await expect(page.getByTestId('menu-quick')).toBeVisible();
  await page.getByTestId('menu-quick').click();
  await expect(page.getByRole('heading', { name: /Quick score/ })).toBeVisible();
});

test('surface choice is saved with the match', async ({ page }) => {
  await page.goto('/match/new');
  await page.getByTestId('surface-clay').click();
  await expect(page.getByTestId('surface-clay')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('opponent-input').fill('Rafa');
  await page.getByTestId('begin-match').click();
  await expect(page.getByText('Quiet, please.')).toBeVisible();
  const surface = (await savedMatches(page))[0]?.surface;
  expect(surface).toBe('clay');
});

test('the + menu offers importing a recording', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-new').click();
  await page.getByTestId('menu-import').click();
  await expect(page.getByRole('heading', { name: /from the tape/ })).toBeVisible();
  await expect(page.getByTestId('import-start')).toBeDisabled();
});

test('importing a video creates a match that Seam scores from the footage', async ({ page }) => {
  await page.goto('/match/import');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('import-files').click();
  await (await chooser).setFiles(path.join(__dirname, 'fixtures', 'two-seconds.mp4'));
  await expect(page.getByText('two-seconds.mp4')).toBeVisible();
  await page.getByTestId('import-opponent').fill('Rafa');
  await page.getByTestId('import-start').click();
  await expect(page.getByRole('heading', { name: 'vs Rafa' })).toBeVisible();
  const saved = (await savedMatches(page))[0];
  expect(saved).toMatchObject({ source: 'imported', status: 'finished' });
  expect(saved.video[0].uri).toMatch(/^idb:\/\//);
  expect(saved.video[0].duration).toBeGreaterThan(1.5);
});
