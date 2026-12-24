import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from '@playwright/test';
import { MATCH, PART_SEC, seedReview } from './seedReview';

/** The video on screen (the other player waits, hidden, behind it). */
const onScreen = (page: Page) =>
  page.evaluate(() => {
    const stage = [...document.querySelectorAll<HTMLElement>('[id^="seam-review-stage-"]')].find((s) => getComputedStyle(s).opacity === '1');
    const v = stage?.querySelector('video');
    return v ? { t: v.currentTime, ready: v.readyState >= 2 && !v.seeking, paused: v.paused, muted: v.muted, stage: stage?.id } : null;
  });

test.beforeEach(async ({ page }) => {
  await seedReview(page);
  await page.goto(`/match/${MATCH.id}/review`);
  await expect.poll(async () => (await onScreen(page))?.ready).toBe(true);
});

test('opens paused, and arrow keys move along the timeline', async ({ page }) => {
  expect((await onScreen(page))?.paused).toBe(true);
  const rally = page.getByRole('slider', { name: 'Point 1 close-up' });
  await rally.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await onScreen(page))?.t).toBeCloseTo(0.4, 1);
});

test('a jump into another part of the recording lands on the point and stays there', async ({ page }) => {
  await page.getByRole('button', { name: 'Skip dead time' }).click(); // leave only the jump moving the video
  await page.getByRole('button', { name: 'Next point', exact: true }).click();
  await expect(page.getByLabel(/^Time 0:0[23]$/)).toBeVisible(); // lands on 2.8 s and plays on
  await page.getByRole('button', { name: 'Pause' }).click();
  // Point 2 starts at 3.8 s: one second before that is 0.8 s into the second part.
  const landed = await onScreen(page);
  expect(landed?.t).toBeGreaterThanOrEqual(3.8 - 1 - PART_SEC - 0.05);
  expect(landed?.muted).toBe(false);
  await page.waitForTimeout(500);
  expect((await onScreen(page))?.t).toBeCloseTo(landed?.t ?? -1, 1);
});

test('shot buttons step through the rally', async ({ page }) => {
  await page.getByRole('button', { name: 'Next shot ›' }).click();
  await expect.poll(async () => (await onScreen(page))?.t).toBeCloseTo(0.5 - 0.3, 1);
  await page.getByRole('button', { name: 'Next shot ›' }).click();
  await expect.poll(async () => (await onScreen(page))?.t).toBeCloseTo(1.2 - 0.3, 1);
  await page.getByRole('button', { name: '‹ Previous shot' }).click();
  await expect.poll(async () => (await onScreen(page))?.t).toBeCloseTo(0.5 - 0.3, 1);
});

test('dragging the timeline moves the video', async ({ page }) => {
  const box = await page.getByRole('slider', { name: 'Match timeline' }).boundingBox();
  if (!box) throw new Error('no timeline');
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 4, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, y, { steps: 8 });
  await page.mouse.move(box.x + box.width * 0.92, y, { steps: 8 });
  await page.mouse.up();
  // 92% of 6 s is 5.5 s: 1.5 s into the third part.
  await expect.poll(async () => (await onScreen(page))?.t).toBeCloseTo(1.52, 1);
  await expect(page.getByLabel('Time 0:05')).toBeVisible();
});

test('overlay layers can be switched on and off', async ({ page }) => {
  await page.getByRole('button', { name: 'Next shot ›' }).click();
  await page.getByRole('button', { name: 'Next shot ›' }).click(); // 0.9 s: the first bounce
  const overlay = page.getByTestId('review-overlay');
  await expect(overlay.getByText(/IN · .*162 km\/h/)).toBeVisible();
  await page.getByRole('button', { name: 'Bounces' }).click();
  await expect(overlay.getByText(/IN · /)).toHaveCount(0);
  const lines = await overlay.locator('line').count();
  await page.getByRole('button', { name: 'Court lines' }).click();
  await expect(overlay.locator('line')).toHaveCount(lines + 9);
});

test('Highlights plays the best points and says why each was chosen', async ({ page }) => {
  await page.getByRole('button', { name: 'Highlights', exact: true }).click();
  await expect(page.getByText('1 · Winner')).toBeVisible();
  await expect(page.getByText(/^2 · /)).toHaveCount(0); // an unforced error is not a highlight
  await expect(page.getByText(/^1 point · /)).toBeVisible();
  // It starts by itself, and stops when the only highlight is over (3.0 s) instead of running on.
  await expect.poll(async () => (await onScreen(page))?.paused).toBe(false);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 8000 });
  await expect(page.getByLabel('Time 0:03')).toBeVisible();
});

test('no serious accessibility violations', async ({ page }) => {
  await page.waitForTimeout(1500);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 160)).join(' | ')}`)).toEqual([]);
});
