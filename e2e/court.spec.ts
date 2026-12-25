import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from '@playwright/test';
import { openAsPlayer } from './fixtures/player';

const serious = async (page: Page): Promise<string[]> => {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 200)}`);
};

test.describe('home', () => {
  test('starts on the surface of your last match, and repaints when you pick another', async ({ page }) => {
    await openAsPlayer(page, '/');
    await expect(page.getByTestId('court-clay')).toHaveAttribute('aria-checked', 'true');
    const paint = () => page.getByTestId('court-paint').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await paint()).toBe('rgb(194, 85, 42)');
    await page.getByTestId('court-grass').click();
    await expect.poll(paint).toBe('rgb(70, 131, 57)');
    await expect(page.getByTestId('court-grass')).toHaveAttribute('aria-checked', 'true');
    await page.reload();
    await expect(page.getByTestId('court-grass')).toHaveAttribute('aria-checked', 'true');
    // The next match is set up on the court you're looking at.
    await page.getByTestId('start-match').click();
    await expect(page.getByTestId('surface-grass')).toHaveAttribute('aria-checked', 'true');
  });

  test('every part of the court goes somewhere', async ({ page }) => {
    await openAsPlayer(page, '/');
    for (const [name, url] of [
      [/^Won against Carlos/, /\/match\/won$/],
      [/^Seam rating/, /\/profile$/],
      [/^1 wins, 1 losses/, /\/matches$/],
      ['Practice drills', /\/practice$/],
      ['Import a recording', /\/match\/import$/],
    ] as const) {
      await page.goto('/');
      await page.getByRole('button', { name }).first().click();
      await expect(page).toHaveURL(url);
    }
  });

  test('a match in progress takes the far end of the court', async ({ page }) => {
    await openAsPlayer(page, '/', {}, ['won', 'live']);
    await page.getByRole('button', { name: 'Match in progress against Alexandra. Resume.' }).click();
    await expect(page.getByTestId('point-me')).toBeVisible();
  });

  test('nothing on the court is cut off on a small phone or a big screen', async ({ page }) => {
    for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      await openAsPlayer(page, '/');
      await page.waitForTimeout(1200);
      const spill = await page.getByTestId('home-court').evaluate((court) =>
        [...court.querySelectorAll('[role=button]')].flatMap((zone) => {
          const outer = zone.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(zone);
          return [...zone.querySelectorAll('div')].filter((d) => d.childElementCount === 0 && d.textContent?.trim() && !d.closest('[aria-hidden]')).flatMap((d) => {
            range.selectNodeContents(d);
            const inner = range.getBoundingClientRect();
            return inner.left < outer.left - 1 || inner.right > outer.right + 1 || inner.top < outer.top - 1 || inner.bottom > outer.bottom + 1 ? [d.textContent] : [];
          });
        }),
      );
      expect(spill, `${viewport.width}×${viewport.height}`).toEqual([]);
    }
  });
});

test('the court you pick colours every tab, and is still there after a reload', async ({ page }) => {
  await openAsPlayer(page, '/');
  await page.getByTestId('court-grass').click();
  const grass = 'rgb(54, 110, 46)';
  const pageColour = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  for (const tab of ['matches', 'practice', 'profile']) {
    await page.getByTestId(`tab-${tab}`).click();
    await expect(page.getByTestId(`tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
    // The screen itself, not just the page behind it: whatever is painted at its left edge.
    await expect
      .poll(() => page.evaluate(() => document.elementsFromPoint(3, 300).map((el) => getComputedStyle(el).backgroundColor).find((c) => c !== 'rgba(0, 0, 0, 0)')))
      .toBe(grass);
  }
  await page.goto('/settings');
  await expect.poll(pageColour).toBe(grass);
});

test.describe('scoring on the court', () => {
  test('the numbers and the ball never get in the way of a tap, however fast', async ({ page }) => {
    await openAsPlayer(page, '/match/live/live?record=0', {}, ['live']);
    const board = page.getByTestId('scoreboard');
    const box = (await page.getByTestId('point-me').boundingBox())!;
    // Straight through the middle of your number, four times without waiting: a whole game.
    for (let i = 0; i < 4; i++) await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.4);
    await expect(board).toHaveAttribute('aria-label', /^Sam 3\. Alexandra 1\./);
  });

  test('the net says what the next point means', async ({ page }) => {
    await openAsPlayer(page, '/match/live/live?record=0', {}, ['live']);
    await expect(page.getByText('Alexandra to serve')).toBeVisible();
    for (let i = 0; i < 3; i++) await page.getByTestId('point-me').click();
    await expect(page.getByText('Break point, Sam')).toBeVisible();
  });
});

test.describe('posters', () => {
  test('matches hang on a wall, filter, and open', async ({ page }) => {
    await openAsPlayer(page, '/matches');
    await expect(page.getByRole('heading', { name: 'Sam’s wall' })).toBeVisible();
    await page.getByRole('button', { name: 'Lost', exact: true }).click();
    await expect(page.getByRole('button', { name: /against Carlos/ })).toHaveCount(0);
    await page.getByRole('button', { name: /^Lost against Venus/ }).click();
    await expect(page.getByRole('heading', { name: 'vs Venus' })).toBeVisible();
  });

  test('the poster keeps its place on the page long after it has arrived', async ({ page }) => {
    await openAsPlayer(page, '/match/won');
    const top = async () => Math.round((await page.getByLabel(/^All 72 points in order/).boundingBox())!.y);
    await page.waitForTimeout(1000);
    const settled = await top();
    // Reanimated's web entrances were pinned out of the page a few seconds in; see ui/Enter.tsx.
    await page.waitForTimeout(3000);
    expect(await top()).toBe(settled);
  });

  test('a finished match names its turning point and shares its poster as a picture', async ({ page }) => {
    await openAsPlayer(page, '/match/won');
    await expect(page.getByText('The point that turned it')).toBeVisible();
    await expect(page.getByLabel(/^All 72 points in order/)).toBeVisible();
    // Phones with a share sheet use it; hide it so both projects check the picture itself.
    await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined }));
    const download = page.waitForEvent('download');
    await page.getByTestId('share-poster').click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('Seam Sam v Carlos.png');
    const png = readFileSync(await file.path());
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1280, 1808]);
    expect(png.length).toBeGreaterThan(40_000);
  });
});

for (const [what, path, settings] of [
  ['clay home', '/', { court: 'clay' }],
  ['grass home', '/', { court: 'grass' }],
  ['clay profile', '/profile', { court: 'clay' }],
  ['grass practice', '/practice', { court: 'grass' }],
  ['night settings', '/settings', { court: 'hard', theme: 'dark' }],
  ['night court', '/', { theme: 'dark' }],
  ['high-contrast court', '/', { highContrast: true }],
  ['scoring', '/match/live/live?record=0', {}],
  ['scoring in high contrast', '/match/live/live?record=0', { highContrast: true }],
  ['a match summary', '/match/won', {}],
  ['a match summary in the dark', '/match/won', { theme: 'dark' }],
  ['the wall in the dark', '/matches', { theme: 'dark' }],
] as const) {
  test(`no serious accessibility violations: ${what}`, async ({ page }) => {
    await openAsPlayer(page, path, settings, ['won', 'lost', 'live']);
    await page.waitForTimeout(2600);
    expect(await serious(page)).toEqual([]);
  });
}
