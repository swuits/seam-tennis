import { expect, Page, test } from '@playwright/test';

declare global {
  interface Window {
    heard: string[];
    spoken: number;
  }
}

/** Notes each sound file that really starts, and any use of the browser's voice. */
const listen = (page: Page) =>
  page.addInitScript(() => {
    window.heard = [];
    window.spoken = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = async function (this: HTMLMediaElement) {
      await play.call(this);
      window.heard.push(/([a-z-]+)(\.[0-9a-f]+)?\.mp3/.exec(this.currentSrc)?.[1] ?? this.currentSrc);
    };
    window.speechSynthesis.speak = () => void (window.spoken += 1);
  });
const heard = (page: Page) => page.evaluate(() => window.heard);

test('points sound different for each player, and nothing speaks', async ({ page }) => {
  await listen(page);
  await page.goto('/welcome');
  await page.getByTestId('welcome-start').click();
  await page.getByTestId('welcome-named').click();
  await page.getByTestId('welcome-placed').click();
  await page.getByTestId('point-opp').click();
  await expect.poll(() => heard(page)).toEqual(['point-opp']);
  await page.getByTestId('point-me').click();
  await expect.poll(() => heard(page)).toEqual(['point-opp', 'point-me']);
  await page.getByTestId('point-me').click();
  await expect.poll(() => heard(page)).toEqual(['point-opp', 'point-me', 'match']);
  expect(await page.evaluate(() => window.spoken)).toBe(0);
});

test('sounds can be turned off', async ({ page }) => {
  await listen(page);
  await page.goto('/settings');
  const toggle = page.getByRole('switch', { name: 'Sound effects' });
  await toggle.click();
  await expect(page.getByRole('button', { name: 'Hear the match sound' })).toBeDisabled();
  expect(await heard(page)).toEqual([]);
  await toggle.click();
  await expect.poll(() => heard(page)).toEqual(['point-me']);
});
