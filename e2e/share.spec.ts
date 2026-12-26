import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, Page, test } from '@playwright/test';
import { MATCH, PART_SEC, seedReview, VISION } from './seedReview';

/** A coach opening a share link, with the server's answers mocked. Needs a build with cloud settings. */
const TOKEN = 'a'.repeat(32);
const clip = readFileSync(path.join(__dirname, 'fixtures', 'two-seconds.mp4'));
/** On Supabase's domain, like real signed links: the site's security policy blocks any other host. */
const FILES = 'https://files.supabase.co';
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

test('a copy with only the points plays from one to the next, on the match clock', async ({ page }) => {
  await page.route('**/api/share-video?*', (r) =>
    r.fulfill({ json: { segments: [{ index: 0, offset: 0, duration: 2, url: `${FILES}/0.mp4` }, { index: 1, offset: 2.8, duration: 2, url: `${FILES}/1.mp4` }], analysis: null } }),
  );
  await page.goto(`/share/${TOKEN}?t=0.5`);
  test.skip(await page.getByText('Check your connection and try again.').waitFor({ timeout: 3000 }).then(() => true, () => false), 'build has no cloud settings');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByLabel('Time 0:04')).toBeVisible({ timeout: 8000 }); // past the gap at 2.0 to 2.8 s, in point 2
  await page.getByRole('button', { name: /^Point 1, / }).click();
  await expect(page.getByLabel(/^Time 0:0[01]$/)).toBeVisible();
});

/** The owner's side. A signed-in account whose cloud is faked: no request reaches a real server. */
async function ownerCloud(page: Page): Promise<{ uploads: string[]; tokens: (string | null)[] }> {
  const seen = { uploads: [] as string[], tokens: [] as (string | null)[] };
  const user = { id: 'aaaaaaaa-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'player@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const session = { access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp: expires })}.c2ln`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: expires, user };
  await page.route(/supabase\.co/, (route) => {
    const req = route.request();
    const headers = { ...cors, 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const { pathname } = new URL(req.url());
    const json = (body: unknown) => route.fulfill({ headers, json: body });
    if (pathname.endsWith('/token')) return json(session);
    if (pathname.endsWith('/user')) return json(user);
    if (pathname.endsWith('/rpc/storage_summary')) return json({ plan: 'free', label: 'Free', limit: 700e6, expiresAt: null, used: 0, streaming: 0, owners: {} });
    if (pathname.endsWith('/rpc/sync_push')) {
      const { p_table, p_rows } = req.postDataJSON() as { p_table: string; p_rows: { id: string; share_token: string | null }[] };
      if (p_table === 'matches') seen.tokens.push(...p_rows.map((r) => r.share_token));
      return json({ before: 0, results: p_rows.map((r, i) => ({ id: r.id, status: 'applied', rev: seen.tokens.length + i + 1 })) });
    }
    if (pathname.includes('/object/upload/sign/')) {
      const file = pathname.split('/videos/')[1];
      if (req.method() === 'PUT') seen.uploads.push(file);
      return json(req.method() === 'PUT' ? { Key: file } : { url: `/object/upload/sign/videos/${file}?token=t` });
    }
    return json([]);
  });
  await page.getByRole('button', { name: 'Sign in or create account' }).click();
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill('long-enough');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(user.email)).toBeVisible();
  return seen;
}

test('sharing a recording that is too big: make the small copy, then turn the link off', async ({ page }) => {
  test.setTimeout(120_000);
  await seedReview(page, undefined, 51);
  await page.goto('/profile');
  test.skip(!(await page.getByRole('button', { name: 'Sign in or create account' }).waitFor({ timeout: 10_000 }).then(() => true, () => false)), 'build has no cloud settings');
  const seen = await ownerCloud(page);
  await page.goto(`/match/${MATCH.id}`);
  await page.getByRole('button', { name: 'Share with coach' }).click();
  await expect(page.getByText(/too big to upload whole/)).toBeVisible();
  await page.getByRole('button', { name: 'Make coach video' }).click();
  await expect(page.getByRole('button', { name: 'Update coach video' })).toBeEnabled({ timeout: 40_000 });
  expect(seen.uploads.length).toBeGreaterThan(0);
  seen.uploads.forEach((f, i) => expect(f).toBe(`aaaaaaaa-0000-4000-8000-000000000001/${MATCH.id}/coach-${i}.mp4`));

  expect(seen.tokens.at(-1)).toMatch(/^[0-9a-f]{32}$/);
  const off = page.getByRole('button', { name: 'Turn off link' });
  await off.scrollIntoViewIfNeeded();
  await off.hover();
  await page.mouse.down();
  await expect(off).toHaveCount(0, { timeout: 5000 });
  await page.mouse.up();
  await expect.poll(() => seen.tokens.at(-1)).toBeNull();
});
