import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { MATCH, PART_SEC, VISION } from './seedReview';

/** A coach opening a share link, with the server's answers mocked. Needs a build with cloud settings. */
const TOKEN = 'a'.repeat(32);
const clip = readFileSync(path.join(__dirname, 'fixtures', 'two-seconds.mp4'));
const FILES = 'https://files.seam.test';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

test.beforeEach(async ({ page }) => {
  await page.route('**/rest/v1/rpc/get_shared_match', (r) =>
    r.fulfill({ headers: cors, json: { match: { ...MATCH, comments: [], video: [] }, comments: MATCH.comments } }),
  );
  await page.route('**/api/share-video?*', (r) =>
    r.fulfill({
      json: { segments: [0, 1, 2].map((index) => ({ index, offset: index * PART_SEC, duration: PART_SEC, url: `${FILES}/${index}.mp4` })), analysis: `${FILES}/vision.json` },
    }),
  );
  // Byte ranges, like the real storage: without them a browser can't start partway into a video.
  await page.route(`${FILES}/*.mp4`, (r) => {
    const [, from, to] = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range ?? '') ?? [];
    const start = Number(from ?? 0);
    const end = to ? Number(to) : clip.length - 1;
    return r.fulfill({
      status: 206,
      headers: { ...cors, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${clip.length}` },
      contentType: 'video/mp4',
      body: clip.subarray(start, end + 1),
    });
  });
  await page.route(`${FILES}/vision.json`, (r) => r.fulfill({ headers: cors, json: VISION }));
});

test('a link to a moment opens there, with the ball tracking drawn on the video', async ({ page }) => {
  await page.goto(`/share/${TOKEN}?t=0.9`);
  // Without cloud settings in the build there is no server to mock.
  test.skip(await page.getByText('Check your connection and try again.').waitFor({ timeout: 3000 }).then(() => true, () => false), 'build has no cloud settings');
  await expect(page.getByTestId('review-overlay').getByText(/IN · .*162 km\/h/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ball trail' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy link to 0:00' })).toBeVisible();
});

test("a coach's note names the point it is about and jumps to it", async ({ page }) => {
  await page.goto(`/share/${TOKEN}`);
  const note = page.getByRole('button', { name: /^Coach at 0:04 · Point 2 · 15.0: Early take-back/ });
  test.skip(await page.getByText('Check your connection and try again.').waitFor({ timeout: 3000 }).then(() => true, () => false), 'build has no cloud settings');
  await note.click();
  await expect(page.getByLabel('Time 0:04')).toBeVisible();
});
