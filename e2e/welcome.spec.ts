import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from '@playwright/test';

const asNewPlayer = { cookies: [], origins: [] };
const serious = async (page: Page): Promise<string[]> => {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 160)}`);
};

test.describe('a new player', () => {
  test.use({ storageState: asNewPlayer });

  test('goes from the opening to scoring a match point, and is not asked again', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Every point, kept.' })).toBeVisible();
    await page.getByTestId('welcome-start').click();
    await page.getByTestId('welcome-name').fill('Robin');
    await expect(page.getByTestId('scoreboard')).toHaveAttribute('aria-label', /Robin 0/);
    await page.getByTestId('welcome-named').click();
    await expect(page.getByTestId('placement')).toBeVisible();
    await page.getByTestId('welcome-placed').click();

    const board = page.getByTestId('scoreboard');
    // Once the match point is up, the name step's own scoreboard fades out with its page.
    await expect(page.getByTestId('point-opp')).toBeVisible();
    await expect(board).toHaveCount(1);
    await expect(board).toHaveAttribute('aria-label', /Game score 40 30/);
    await page.getByTestId('point-opp').click();
    await expect(board).toHaveAttribute('aria-label', /Deuce/i);
    await page.getByRole('button', { name: 'Undo last point' }).click();
    await page.getByTestId('point-me').click();
    await expect(page.getByRole('heading', { name: /Game, set\s+and match\./ })).toBeVisible();
    await page.getByTestId('welcome-match').click();
    await expect(page.getByTestId('begin-match')).toBeVisible();

    await page.goto('/');
    await expect(page.getByTestId('start-match')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Robin’s court' })).toBeVisible();
    await expect(page.getByText('Your matches will show up here.')).toHaveCount(0);
    await page.goto('/matches');
    // The practice point is never saved as a match.
    await expect(page.getByText('Your matches will show up here.')).toBeVisible();
  });

  test('can skip, and can go back a step', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('welcome-start').click();
    await page.getByRole('button', { name: 'Back' }).click();
    // The page we just left is gone, not lingering behind this one.
    await expect(page.getByTestId('welcome-skip')).toHaveCount(1);
    await page.getByTestId('welcome-skip').click();
    await expect(page.getByTestId('start-match')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('start-match')).toBeVisible();
  });

  test('raising the phone clears the net, by keyboard and by drag', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('welcome-start').click();
    await page.getByTestId('welcome-named').click();
    const view = page.getByTestId('placement');
    await view.focus();
    await page.waitForTimeout(1900); // It climbs by itself first.
    for (let i = 0; i < 4; i++) {
      await view.press('ArrowUp');
      await page.waitForTimeout(450);
    }
    await expect(page.getByText(/far baseline clears the net/)).toBeVisible();
    await expect(view).toHaveAttribute('aria-valuetext', /far baseline clears/);
    const box = (await view.boundingBox())!;
    await page.mouse.move(box.x + 60, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + box.height, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByText(/Too low/)).toBeVisible();
  });

  test('every step is accessible', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(2200);
    expect(await serious(page)).toEqual([]);
    for (const next of ['welcome-start', 'welcome-named', 'welcome-placed']) {
      await page.getByTestId(next).click();
      await page.waitForTimeout(1900);
      expect(await serious(page)).toEqual([]);
    }
  });

  test('links into other screens open directly', async ({ page }) => {
    await page.goto('/practice');
    await expect(page.getByRole('button', { name: 'Start practice' })).toBeVisible();
  });
});

test('replaying the welcome from Settings returns to Home and keeps the name', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Replay the welcome' }).click();
  await page.getByTestId('welcome-start').click();
  await page.getByTestId('welcome-name').fill('Robin');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByTestId('welcome-skip')).toHaveCount(1);
  await page.getByTestId('welcome-skip').click();
  await expect(page.getByTestId('start-match')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Robin’s court' })).toBeVisible();
});

test('the opening never blocks a tap', async ({ page }) => {
  await page.goto('/', { waitUntil: 'commit' });
  await page.getByTestId('opening').waitFor({ state: 'attached' });
  await page.getByTestId('start-match').click({ timeout: 1500 });
  await expect(page.getByTestId('begin-match')).toBeVisible();
});

test('the opening ends with the ball on your baseline, and does not replay on reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('opening')).toHaveCount(0, { timeout: 4000 });
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('start-match')).toBeVisible();
  await page.waitForTimeout(450);
  await expect(page.getByTestId('opening')).toHaveCount(0);
});

test('with Reduce Motion the opening is only a short fade', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('start-match')).toBeVisible();
  await page.waitForTimeout(450);
  await expect(page.getByTestId('opening')).toHaveCount(0);
});
