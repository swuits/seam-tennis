import { expect, Page, test } from '@playwright/test';
import { openAsPlayer } from './fixtures/player';

/** Notes every page change the app animates, and the longest the app froze. */
const watch = (page: Page) =>
  page.addInitScript(() => {
    const seen: string[] = [];
    const w = window as unknown as { moves: string[]; frozen: number; solid: number };
    w.moves = seen;
    w.frozen = 0;
    new MutationObserver(() => {
      const move = document.documentElement.dataset.move;
      if (move) seen.push(move);
      // How visible the Settings page is at the very moment it starts to move.
      if (move !== 'push') return;
      w.solid = 0;
      let e: Element | null = document.querySelector('[role="switch"][aria-label="High contrast"]');
      if (e) w.solid = 1;
      for (; e; e = e.parentElement) w.solid = Math.min(w.solid, Number(getComputedStyle(e).opacity));
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-move'] });
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      w.frozen = Math.max(w.frozen, now - last);
      last = now;
    }, 10);
  });
const moves = (page: Page) => page.evaluate(() => (window as unknown as { moves: string[] }).moves.splice(0));
const settled = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.dataset.move ?? 'still')).toBe('still');

test.describe('moving between pages', () => {
  test.beforeEach(({ page }) => watch(page));

  test('a poster flies from the wall into its match, and back to where it hung', async ({ page }) => {
    await openAsPlayer(page, '/matches');
    const poster = page.getByRole('button', { name: /against/ }).first();
    await poster.click();
    await expect(page.getByTestId('share-poster')).toBeVisible();
    await settled(page);
    expect(await moves(page)).toEqual(['poster']);

    await page.evaluate(() => {
      (window as unknown as { frozen: number }).frozen = 0;
      history.back();
    });
    await expect(poster).toBeVisible();
    await settled(page);
    expect(await moves(page)).toEqual(['poster']);
    // Leaving a long match used to stop everything for over a second.
    expect(await page.evaluate(() => (window as unknown as { frozen: number }).frozen)).toBeLessThan(700);
  });

  test('pages slide in with their content already on them, and out by the header’s back button', async ({ page }) => {
    await openAsPlayer(page, '/profile');
    await page.getByRole('button', { name: /Settings/ }).click();
    await expect(page.getByRole('switch', { name: 'High contrast' })).toBeVisible();
    await settled(page);
    expect(await page.evaluate(() => (window as unknown as { solid: number }).solid)).toBe(1);
    await page.getByRole('link', { name: /back/i }).or(page.getByRole('button', { name: /back/i })).first().click();
    await expect(page).toHaveURL(/\/profile$/);
    await settled(page);
    expect(await moves(page)).toEqual(['push', 'back']);
  });

  test('forms come up like a sheet; tabs move the way you are heading', async ({ page }) => {
    await openAsPlayer(page, '/');
    await page.getByTestId('tab-new').click();
    await page.getByTestId('menu-match').click();
    await expect(page).toHaveURL(/\/match\/new$/);
    await settled(page);
    await page.evaluate(() => history.back());
    await expect(page.getByTestId('tab-profile')).toBeVisible();
    await settled(page);
    await page.getByTestId('tab-profile').click();
    await settled(page);
    await page.getByTestId('tab-matches').click();
    await expect(page).toHaveURL(/\/matches$/);
    await settled(page);
    expect(await moves(page)).toEqual(['sheet-up', 'sheet-down', 'tab-right', 'tab-left']);
  });

  test('never makes you wait: taps during a transition count, and the last one wins', async ({ page }) => {
    await openAsPlayer(page, '/');
    // About as fast as two thumbs can go, and well inside a 340 ms transition.
    for (const tab of ['matches', 'practice', 'profile', 'matches', 'practice']) {
      await page.getByTestId(`tab-${tab}`).click({ force: true, delay: 0 });
      await page.waitForTimeout(90);
    }
    await expect(page).toHaveURL(/\/practice$/);
    await settled(page);
    await expect(page.getByTestId('tab-practice')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('First serves', { exact: false }).first()).toBeVisible();
  });

  test('with Reduce Motion on, pages only fade', async ({ page }) => {
    await openAsPlayer(page, '/matches', { reduceMotion: true });
    await page.getByRole('button', { name: /against/ }).first().click();
    await expect(page.getByTestId('share-poster')).toBeVisible();
    await settled(page);
    expect(await moves(page)).toEqual(['fade']);
  });

  test('works in a browser without page transitions', async ({ page }) => {
    await page.addInitScript(() => delete (Document.prototype as { startViewTransition?: unknown }).startViewTransition);
    await openAsPlayer(page, '/matches');
    await page.getByRole('button', { name: /against/ }).first().click();
    await expect(page.getByTestId('share-poster')).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('button', { name: /against/ }).first()).toBeVisible();
    expect(await moves(page)).toEqual([]);
  });
});
