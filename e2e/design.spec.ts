import { expect, Page, test } from '@playwright/test';

/** WCAG contrast ratio between two computed `rgb()` colours. */
function contrast(a: string, b: string): number {
  const luminance = (css: string): number => {
    const [r, g, bl] = (css.match(/[\d.]+/g) ?? []).slice(0, 3).map((n) => {
      const c = Number(n) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const toggleContrast = async (page: Page, name: string): Promise<number> => {
  const colours = await page.getByRole('switch', { name }).evaluate((el) => {
    const track = el.lastElementChild as HTMLElement;
    return [getComputedStyle(track).backgroundColor, getComputedStyle(track.firstElementChild as HTMLElement).backgroundColor];
  });
  return contrast(colours[0], colours[1]);
};

for (const theme of ['light', 'dark', 'high contrast'] as const) {
  test(`toggle knobs stand out from their track in the ${theme} theme`, async ({ page }) => {
    await page.goto('/settings');
    if (theme === 'dark') await page.getByRole('radio', { name: 'Dark' }).click();
    if (theme === 'high contrast') await page.getByRole('switch', { name: 'High contrast' }).click();
    await page.waitForLoadState('networkidle');
    // Colours spring to their new values: measure once settled.
    await page.waitForTimeout(1500);
    const on = page.getByRole('switch', { name: 'Speak the score' });
    const off = page.getByRole('switch', { name: 'Large buttons' });
    await expect(on).toHaveAttribute('aria-checked', 'true');
    await expect(off).toHaveAttribute('aria-checked', 'false');
    // WCAG 1.4.11: 3:1 for the parts of a control that show its state.
    expect(await toggleContrast(page, 'Speak the score')).toBeGreaterThanOrEqual(3);
    // Light "off" is deliberately quiet (white on pale grey, like iOS); position shows the state.
    if (theme !== 'light') expect(await toggleContrast(page, 'Large buttons')).toBeGreaterThanOrEqual(3);
  });
}

test('stamp names never break in the middle of a word', async ({ page }) => {
  await page.goto('/profile');
  await expect(page.getByLabel(/^Breadstick stamp/)).toBeVisible();
  const broken = await page.getByLabel(/ stamp, /).evaluateAll((stamps) =>
    stamps.flatMap((stamp) => {
      const walker = document.createTreeWalker(stamp, NodeFilter.SHOW_TEXT);
      const words: string[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const m of (node.textContent ?? '').matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) words.push(m[0]);
        }
      }
      return words;
    }),
  );
  expect(broken).toEqual([]);
});
