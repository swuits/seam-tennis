/** Player profile, Video storage and Data & privacy. The cloud is faked: no request reaches a real server. */
import { readFile } from 'fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from '@playwright/test';

const USER = { id: 'aaaaaaaa-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'player@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const MB = 1_000_000;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

/** An unsigned token in the right shape: the client only reads its expiry. */
const token = (): string => {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: USER.id, exp: Math.floor(Date.now() / 1000) + 3600 })}.c2ln`;
};

async function fakeCloud(page: Page, options: { deleted?: object[] } = {}): Promise<{ calls: string[] }> {
  const calls: string[] = [];
  await page.route(/supabase\.co/, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = new URL(req.url());
    const json = (body: unknown) => route.fulfill({ status: 200, headers: cors, json: body });
    calls.push(`${req.method()} ${url.pathname}`);
    if (url.pathname.endsWith('/token')) return json({ access_token: token(), refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER });
    if (url.pathname.endsWith('/user')) return json(USER);
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204, headers: cors });
    if (url.pathname.endsWith('/rpc/storage_summary')) return json({ plan: 'free', label: 'Free', limit: 700 * MB, expiresAt: null, used: 560 * MB, streaming: 0, owners: {} });
    if (url.pathname.endsWith('/rpc/sync_push')) {
      const rows = (req.postDataJSON() as { p_rows: { id: string }[] }).p_rows;
      return json({ before: 0, results: rows.map((r, i) => ({ id: r.id, status: 'applied', rev: i + 1 })) });
    }
    if (url.pathname.endsWith('/matches') && url.searchParams.get('deleted') === 'eq.true') return json(options.deleted ?? []);
    if (url.pathname.includes('/storage/v1/object/list')) return json([]);
    return json([]);
  });
  return { calls };
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Sign in or create account' }).click();
  await page.getByLabel('Email').fill(USER.email);
  await page.getByLabel('Password', { exact: true }).fill('long-enough');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(USER.email)).toBeVisible();
}

const scan = async (page: Page) => {
  await page.waitForTimeout(700); // entrance fade: contrast is measured on the settled page
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
};

const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

async function hold(page: Page, name: string): Promise<void> {
  const button = page.getByRole('button', { name });
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  if (!box) throw new Error(`${name} is not on screen`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1200);
  await page.mouse.up();
}

test('player profile is saved: hand, level with its rules, racket', async ({ page }) => {
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Player profile & rackets' }).click();
  await page.getByRole('radio', { name: 'Left' }).click();
  await page.getByRole('radio', { name: 'NTRP' }).click();
  await page.getByLabel('Your NTRP').fill('9');
  await page.getByLabel('Your NTRP').blur();
  await expect(page.getByText('NTRP goes from 1.0 to 7.0.')).toBeVisible();
  await page.getByLabel('Your NTRP').fill('4.5');
  await page.getByLabel('Your NTRP').blur();
  await page.getByRole('button', { name: 'Add a racket' }).click();
  await page.getByRole('button', { name: 'Save racket' }).click();
  await expect(page.getByText('Give the racket a name.')).toBeVisible();
  await page.getByLabel('Racket', { exact: true }).fill('Blade 98');
  await page.getByLabel('Tension (lb)').fill('52');
  await page.getByRole('button', { name: 'Save racket' }).click();
  await expect(page.getByText('52 lb')).toBeVisible();
  await page.getByRole('radio', { name: 'Kilograms' }).click();
  await expect(page.getByText('23.6 kg')).toBeVisible();
  await scan(page);

  await page.goto('/player');
  await expect(page.getByRole('radio', { name: 'Left' })).toBeChecked();
  await expect(page.getByLabel('Your NTRP')).toHaveValue('4.5');
  await expect(page.getByText('Blade 98')).toBeVisible();
});

test('signed out: storage and privacy explain that everything is on this device', async ({ page }) => {
  await page.goto('/storage');
  await expect(page.getByText('No video yet.', { exact: false })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Upload on Wi-Fi only' })).toBeChecked();
  await scan(page);
  await page.goto('/privacy');
  await expect(page.getByText('Everything is saved on this device only.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete account' })).toHaveCount(0);
  await scan(page);
});

test('signed in: storage shows the budget', async ({ page }) => {
  await fakeCloud(page);
  await signIn(page);
  await page.getByRole('button', { name: 'Video storage' }).click();
  await expect(page.getByText('560 MB of 700 MB')).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Cloud video used' })).toHaveAttribute('aria-valuenow', '80');
  await scan(page);
});

test('a match saved by the old version is imported, and its cloud-only video needs a deliberate hold to delete', async ({ page }) => {
  const at = '2026-12-20T10:00:00.000Z';
  const id = 'cccccccc-0000-4000-8000-000000000003';
  const format = { bestOf: 3, gamesPerSet: 6, noAd: false, tiebreakPoints: 7, finalSet: 'tiebreak', matchTiebreakPoints: 10 };
  const video = [{ index: 0, uri: 'idb://gone', offset: 0, duration: 60, remotePath: `${USER.id}/${id}/seg-0.mp4` }];
  const old = { id, kind: 'singles', myName: 'Me', opponentName: 'Sasha', format, firstServer: 'me', points: [], status: 'finished', createdAt: at, updatedAt: at, video, comments: [] };
  await page.goto('/');
  await page.evaluate((m) => {
    localStorage.clear();
    localStorage.setItem('seam-store-v1', JSON.stringify({ state: { matches: { [m.id]: m } }, version: 1 }));
  }, old);
  await fakeCloud(page);
  await signIn(page);
  expect(await page.evaluate(() => localStorage.getItem('seam-store-v1'))).toBeNull();
  await page.getByRole('button', { name: 'Video storage' }).click();
  await expect(page.getByText('Only in the cloud', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Manage' }).click();
  await expect(page.getByText('may hold the only copy', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove the backup' })).toHaveCount(0);
  await scan(page);
  await hold(page, 'Hold to delete the cloud video');
  await expect(page.getByText('Video deleted from the cloud.')).toBeVisible();
  await expect(page.getByText('On the device that recorded it', { exact: false })).toBeVisible();
});

test('signed in: sync status, restoring a deleted match, erasing the device', async ({ page }) => {
  const at = '2026-12-20T10:00:00.000Z';
  const gone = { id: 'bbbbbbbb-0000-4000-8000-000000000009', kind: 'singles', myName: 'Me', opponentName: 'Robin', format: { bestOf: 3, gamesPerSet: 6, noAd: false, tiebreakPoints: 7, finalSet: 'tiebreak', matchTiebreakPoints: 10 }, firstServer: 'me', points: [], status: 'finished', createdAt: at, updatedAt: at, video: [], comments: [] };
  await fakeCloud(page, { deleted: [{ id: gone.id, data: gone, updated_at: at }] });
  await signIn(page);
  await page.getByRole('button', { name: 'Data & privacy' }).click();
  await expect(page.getByText('Everything is in the cloud')).toBeVisible();
  await page.getByRole('button', { name: 'Show deleted items' }).click();
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('vs Robin is back.')).toBeVisible();
  await scan(page);

  await page.getByRole('button', { name: 'Erase this device' }).click();
  await hold(page, 'Hold to erase this device');
  await expect(page.getByText('This device is empty.')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('seam2:matches') || k.includes('auth-token')))).toEqual([]);
});

test('deleting the account calls the server and signs out', async ({ page }) => {
  const { calls } = await fakeCloud(page);
  await signIn(page);
  await page.getByRole('button', { name: 'Data & privacy' }).click();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await hold(page, 'Hold to delete my account');
  await expect(page.getByText('Your account and everything in the cloud are deleted.')).toBeVisible();
  expect(calls).toContain('POST /rest/v1/rpc/delete_my_account');
  await expect(page.getByRole('button', { name: 'Delete account' })).toHaveCount(0);
});

test('the export downloads as JSON', async ({ page }) => {
  await page.goto('/privacy');
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export everything' }).click();
  const file = await waiting;
  expect(file.suggestedFilename()).toMatch(/^seam-export-\d{4}-\d\d-\d\d\.json$/);
  expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toMatchObject({ app: 'Seam', matches: [] });
});

for (const width of [320, 768, 1440]) {
  test(`fits ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await fakeCloud(page);
    await signIn(page);
    for (const path of ['player', 'storage', 'privacy']) {
      await page.goto(`/${path}`);
      await expect(page.getByRole('header').or(page.getByRole('heading')).first()).toBeVisible();
      await page.waitForTimeout(600);
      await noSidewaysScroll(page);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${path}-${width}.png`, fullPage: true });
    }
  });
}
