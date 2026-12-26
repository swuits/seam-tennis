/** The black screen: filming goes on underneath, and waking it never scores a point. */
import { expect, Page, test } from '@playwright/test';

const start = async (page: Page, automatic: boolean): Promise<string> => {
  await page.goto('/match/new');
  await page.getByTestId('opponent-input').fill('Alex');
  // Chrome's fake microphone beeps like a rally; without this a question could wake the screen.
  await page.getByRole('switch', { name: 'Detect when points end' }).click();
  if (automatic) await page.getByRole('switch', { name: 'Black screen while recording' }).click();
  await page.getByTestId('begin-match').click();
  await expect(page.getByLabel(/^Recording(, rally in progress)?$/)).toBeVisible();
  return page.url().match(/match\/([^/]+)\/live/)![1];
};

test('goes black by the button, keeps filming, and the waking tap does nothing else', async ({ page }) => {
  await start(page, false);
  const target = (await page.getByTestId('point-me').boundingBox())!;
  await page.getByTestId('go-black').click();
  const cover = page.getByTestId('black-screen');
  await expect(cover).toBeVisible();
  await expect(cover).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(page.getByText('Still recording')).toBeVisible();
  await expect(page.getByText('Still recording')).toBeHidden({ timeout: 8000 });
  await page.waitForTimeout(1500);

  // Tap right where "My point" is underneath.
  await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2);
  await expect(cover).toBeHidden();
  await expect(page.getByTestId('scoreboard')).toHaveAttribute('aria-label', /Game score 0 0/);

  await page.getByRole('button', { name: 'End match' }).click({ delay: 1100 });
  await expect(page.getByRole('heading', { name: 'vs Alex' })).toBeVisible();
});

test('goes black by itself when the option is on', async ({ page }) => {
  await start(page, true);
  await expect(page.getByTestId('black-screen')).toBeVisible({ timeout: 25_000 });
  await page.getByTestId('black-screen').click();
  await expect(page.getByTestId('black-screen')).toBeHidden();
});

test('lights up when recording stops', async ({ page }) => {
  await start(page, false);
  await page.getByTestId('go-black').click();
  await expect(page.getByTestId('black-screen')).toBeVisible();
  await page.evaluate(() => {
    const stream = document.querySelector('video')!.srcObject as MediaStream;
    stream.getTracks().forEach((track) => {
      track.stop();
      track.dispatchEvent(new Event('ended'));
    });
  });
  await expect(page.getByTestId('black-screen')).toBeHidden();
});
