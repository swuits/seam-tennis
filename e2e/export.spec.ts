import { Page, expect, test } from '@playwright/test';
import { beeps, colour, describe as measure, flashes, makeClip, worstGap } from '../scripts/export-check.mjs';
import { MATCH, PART_SEC, seedReview } from './seedReview';

/** Makes real videos in the browser, then opens the downloaded files with ffmpeg. */
test.setTimeout(60_000);

async function open(page: Page, file?: string): Promise<void> {
  await seedReview(page, file);
  await page.goto(`/match/${MATCH.id}/review?t=0.9`);
  await expect(page.getByText('Make a video')).toBeVisible();
}

async function make(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Make video' }).click();
  const save = page.getByRole('button', { name: 'Download' });
  await expect(save).toBeVisible({ timeout: 45_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
  expect(download.suggestedFilename()).toMatch(/^Seam vs Alex .*\.mp4$/);
  return download.path();
}

test('a TikTok clip shows the right moments, in sync, the right way up and in the right colours', async ({ page }, info) => {
  const source = makeClip(info.outputPath('source.mp4'), { seconds: PART_SEC });
  await open(page, source);
  await expect(page.getByText(/1080 × 1920/)).toBeVisible();
  await page.getByRole('button', { name: 'Follow the ball' }).click();
  const file = await make(page);

  const { width, height, codecs, seconds, frames } = measure(file);
  expect({ width, height, codecs }).toEqual({ width: 1080, height: 1920, codecs: ['h264', 'aac'] });
  expect(seconds).toBeCloseTo(3, 0); // 0 s to 3.0 s, across two parts of the recording
  expect(Math.abs(frames - 90)).toBeLessThanOrEqual(1);

  const seen = flashes(file, '200:100:800:900');
  expect(worstGap(seen, [0, 1, 2])).toBeLessThanOrEqual(0.034);
  expect(worstGap(beeps(file), seen)).toBeLessThanOrEqual(0.04);

  const [red, green] = colour(file, 1.5, '100:50:20:680');
  expect(red).toBeGreaterThan(150);
  expect(green).toBeLessThan(90);
  const [before, after] = [colour(source, 1.5, '200:100:300:400'), colour(file, 1.5, '168:84:253:1000')];
  before.forEach((v: number, i: number) => expect(Math.abs(v - after[i])).toBeLessThanOrEqual(6));
});

test('a sideways phone recording comes out upright', async ({ page }, info) => {
  await open(page, makeClip(info.outputPath('source.mp4'), { seconds: PART_SEC, width: 720, height: 1280, sideways: true }));
  await page.getByRole('button', { name: 'Follow the ball' }).click();
  const [red, green] = colour(await make(page), 1.5, '100:100:20:20');
  expect(red).toBeGreaterThan(150);
  expect(green).toBeLessThan(90);
});

test('captions can be switched off and on', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Follow the ball' }).click();
  await page.getByRole('button', { name: 'Captions' }).click();
  expect(Math.max(...colour(await make(page), 1, '1000:200:40:230'))).toBeLessThan(30); // just the dark bar
  await page.getByRole('button', { name: 'Make another' }).click();
  await page.getByRole('button', { name: 'Captions' }).click();
  expect(Math.max(...colour(await make(page), 1, '200:60:440:270'))).toBeGreaterThan(30);
});

test('one point can be exported for YouTube, 1920×1080', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'YouTube' }).click();
  await page.getByRole('button', { name: 'Just this point' }).click();
  await expect(page.getByText(/1920 × 1080 .* point 1/)).toBeVisible();
  expect(measure(await make(page))).toMatchObject({ width: 1920, height: 1080 });
});
