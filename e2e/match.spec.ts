import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from '@playwright/test';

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

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'End match' }).click();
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

for (const path of ['/', '/match/new', '/practice', '/profile', '/settings']) {
  test(`no serious accessibility violations on ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(serious.map((v) => `${v.id}: ${v.nodes.length} node(s)`)).toEqual([]);
  });
}
