import { expect, Page, test } from '@playwright/test';
import { openAsPlayer } from './fixtures/player';

const best = (page: Page) => page.evaluate(() => {
  const saved = Object.keys(localStorage).map((k) => localStorage.getItem(k) ?? '').find((v) => v.includes('"keepUpsBest"'));
  return Number(saved?.match(/"keepUpsBest":(\d+)/)?.[1] ?? 0);
});

/** Plays from inside the page, tapping `share` of the way through each flight, `taps` times. */
const play = (page: Page, taps: number, share: number) =>
  page.getByTestId('keep-ups').evaluate(
    async (el, { taps, share }) => {
      const tap = () => (el as HTMLElement).click();
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      tap();
      for (let i = 0; i < taps; i += 1) {
        await wait(Math.max(560, Math.round(1150 * 0.965 ** i)) * share);
        tap();
      }
    },
    { taps, share },
  );

test.describe('keep-ups, the game on Home', () => {
  test('counts each hit, keeps your best, and shows it next time', async ({ page }) => {
    await openAsPlayer(page, '/');
    const box = page.getByTestId('keep-ups');
    await expect(box).toContainText('Tap the ball');
    await play(page, 4, 0.8);
    await expect(page.getByTestId('keep-ups-count')).toHaveText('4');
    await expect(box).toContainText('New best!');
    await expect.poll(() => best(page)).toBe(4);
    // A worse go doesn't lower it.
    await play(page, 1, 0.8);
    await expect(box).toContainText('Best 4');
    await page.reload();
    await expect(page.getByTestId('keep-ups-count')).toHaveText('4');
    await expect(box).toHaveAccessibleName(/Your best is 4/);
  });

  test('swinging too early misses', async ({ page }) => {
    await openAsPlayer(page, '/');
    await play(page, 3, 0.3);
    await expect(page.getByTestId('keep-ups')).toContainText('Best 0');
    expect(await best(page)).toBe(0);
  });

  test('plays by touch and by keyboard', async ({ page }) => {
    await openAsPlayer(page, '/', { reduceMotion: true });
    const box = page.getByTestId('keep-ups');
    await box.click();
    await expect(box).toContainText('Keep it up');
    await expect(box).toContainText('Best 0');
    await box.focus();
    await page.keyboard.press('Enter');
    await expect(box).toContainText('Keep it up');
    await expect(page).toHaveURL(/\/$/);
  });
});
