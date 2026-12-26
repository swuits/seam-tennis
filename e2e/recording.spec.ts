/** Recording must survive what happens on a real court: crashes, closed tabs, a lost camera. */
import { BrowserContext, expect, Page, test } from '@playwright/test';

interface Seg {
  index: number;
  uri: string;
  offset: number;
  duration?: number;
}

/** Shown only while video is really being captured. The fake microphone beeps, so it may say "rally". */
const recordingSign = (page: Page) => page.getByLabel(/^Recording(, rally in progress)?$/);

async function startRecording(page: Page): Promise<string> {
  await page.goto('/match/new');
  await page.getByTestId('opponent-input').fill('Alex');
  await page.getByTestId('begin-match').click();
  await expect(recordingSign(page)).toBeVisible();
  return page.url().match(/match\/([^/]+)\/live/)![1];
}

/** The match's video list, as saved on the device. */
const savedVideo = (page: Page, id: string): Promise<Seg[]> =>
  page.evaluate((matchId) => JSON.parse(localStorage.getItem(`seam2:matches:${matchId}`) ?? '{}').video ?? [], id);

/** Load a saved part in a <video> element and return its size, to prove it really plays. */
const playedWidth = (page: Page, uri: string): Promise<number> =>
  page.evaluate(async (key) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('seam-video');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const blob = await new Promise<Blob>((resolve) => {
      const req = db.transaction('segments').objectStore('segments').get(key);
      req.onsuccess = () => resolve(req.result);
    });
    const video = document.createElement('video');
    video.src = URL.createObjectURL(blob);
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = () => reject(new Error('Video does not play'));
    });
    return video.videoWidth;
  }, uri.replace('idb://', ''));

/** Kill the tab with no chance to clean up, as a crash or a dead battery would, then come back. */
async function crashAndReopen(page: Page, context: BrowserContext, path: string): Promise<Page> {
  const reopened = await context.newPage();
  await page.close({ runBeforeUnload: false });
  await reopened.goto(path);
  return reopened;
}

test('video survives a crash in the middle of a part', async ({ page, context }) => {
  const id = await startRecording(page);
  await page.waitForTimeout(5000);
  expect(await savedVideo(page, id)).toEqual([]);

  const reopened = await crashAndReopen(page, context, '/matches');

  await expect.poll(async () => (await savedVideo(reopened, id)).length).toBe(1);
  const [seg] = await savedVideo(reopened, id);
  expect(seg.duration).toBeGreaterThanOrEqual(3);
  expect(seg.offset).toBeLessThan(3);
  expect(await playedWidth(reopened, seg.uri)).toBeGreaterThan(0);
});

test('reopening a crashed match keeps the old video and adds to it', async ({ page, context }) => {
  const id = await startRecording(page);
  await page.waitForTimeout(3500);
  const reopened = await crashAndReopen(page, context, `/match/${id}/live?record=1`);
  await expect(recordingSign(reopened)).toBeVisible();
  await reopened.waitForTimeout(2500);
  await reopened.getByRole('button', { name: 'End match' }).click({ delay: 1100 });
  await expect(reopened.getByRole('heading', { name: 'vs Alex' })).toBeVisible();
  const segs = await savedVideo(reopened, id);
  expect(segs.map((s) => s.index)).toEqual([0, 1]);
  expect(segs[1].offset).toBeGreaterThan(segs[0].offset + (segs[0].duration ?? 0) - 1);
});

test('the last part is saved before the match screen closes', async ({ page }) => {
  const id = await startRecording(page);
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'End match' }).click({ delay: 1100 });
  await expect(page.getByRole('heading', { name: 'vs Alex' })).toBeVisible();
  const segs = await savedVideo(page, id);
  expect(segs).toHaveLength(1);
  expect(await playedWidth(page, segs[0].uri)).toBeGreaterThan(0);
});

test('recording carries on after the camera is taken away', async ({ page }) => {
  const id = await startRecording(page);
  await page.waitForTimeout(2000);
  await page.evaluate(() => {
    const stream = document.querySelector('video')!.srcObject as MediaStream;
    stream.getTracks().forEach((track) => {
      track.stop();
      track.dispatchEvent(new Event('ended'));
    });
  });
  await expect(recordingSign(page)).toBeHidden();
  await expect(recordingSign(page)).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'End match' }).click({ delay: 1100 });
  await expect(page.getByRole('heading', { name: 'vs Alex' })).toBeVisible();
  expect((await savedVideo(page, id)).length).toBeGreaterThanOrEqual(2);
});

test('pieces left over from an interrupted save never replace the saved video', async ({ page, context }) => {
  const id = await startRecording(page);
  await page.waitForTimeout(4500);
  // What a tab that died while finishing a part leaves behind: the joined video, and some of its pieces.
  const joined = await page.evaluate(async (owner) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open('seam-video');
      req.onsuccess = () => resolve(req.result);
    });
    const t = db.transaction(['segments', 'chunks'], 'readwrite');
    const chunks = t.objectStore('chunks');
    const range = IDBKeyRange.bound(`${owner}/0/`, `${owner}/0/\uffff`);
    const all = await new Promise<Blob[]>((resolve) => {
      const req = chunks.getAll(range);
      req.onsuccess = () => resolve(req.result);
    });
    const video = new Blob(all, { type: all[0].type });
    t.objectStore('segments').put(video, `${owner}/0`);
    chunks.delete(IDBKeyRange.bound(`${owner}/0/`, `${owner}/0/${String(all.length - 2).padStart(6, '0')}`));
    await new Promise((resolve) => (t.oncomplete = resolve));
    return video.size;
  }, id);
  const reopened = await crashAndReopen(page, context, '/matches');
  await expect.poll(async () => (await savedVideo(reopened, id)).length).toBe(1);
  const [seg] = await savedVideo(reopened, id);
  expect(await playedWidth(reopened, seg.uri)).toBeGreaterThan(0);
  const size = await reopened.evaluate(async (key) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open('seam-video');
      req.onsuccess = () => resolve(req.result);
    });
    return new Promise<number>((resolve) => {
      const req = db.transaction('segments').objectStore('segments').get(key);
      req.onsuccess = () => resolve(req.result.size);
    });
  }, `${id}/0`);
  expect(size).toBeGreaterThanOrEqual(joined);
});
