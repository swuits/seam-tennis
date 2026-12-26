/** The framing check, with a fake camera that films a (drawn) tennis court. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { chromium, expect, Page, test } from '@playwright/test';
import { drawCourt, Scene } from '../src/test/syntheticCourt';

const SCENE: Scene = { back: 8, up: 3.5, side: 0, fov: 104, pan: 0, down: 12, roll: 0, ground: 90, paint: 230, noise: 6, shadows: 1, clutter: 3, seed: 1 };

/** A one-frame Y4M video, which Chrome plays in a loop as its camera. */
function cameraFile(name: string, scene: Scene): string {
  const { image } = drawCourt(scene, 640, 360);
  const file = path.join(os.tmpdir(), `seam-e2e-${process.pid}-${name}.y4m`);
  const colour = Buffer.alloc((640 * 360) / 2, 128);
  fs.writeFileSync(file, Buffer.concat([Buffer.from('YUV4MPEG2 W640 H360 F30:1 Ip A1:1 C420jpeg\nFRAME\n'), Buffer.from(image.data), colour]));
  return file;
}

async function withCamera(scene: Scene, name: string, baseURL: string, run: (page: Page) => Promise<void>): Promise<void> {
  const file = cameraFile(name, scene);
  const browser = await chromium.launch({
    channel: 'chromium',
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${file}`],
  });
  try {
    const context = await browser.newContext({ baseURL, permissions: ['camera', 'microphone'], viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();
    await page.goto('/match/new');
    await page.getByTestId('opponent-input').fill('Alex');
    await page.getByTestId('begin-match').click();
    await run(page);
  } finally {
    await browser.close();
    fs.rmSync(file, { force: true });
  }
}

test.skip(({ isMobile }) => isMobile, 'the camera picture is the same on both');

test('says when the whole court is in view, then gets out of the way', async ({ baseURL }) => {
  await withCamera(SCENE, 'good', baseURL!, async (page) => {
    await expect(page.getByTestId('framing')).toHaveText('Whole court in view', { timeout: 20_000 });
    await expect(page.getByTestId('framing')).toBeHidden({ timeout: 10_000 });
  });
});

test('says which way to turn when a side is cut off', async ({ baseURL }) => {
  await withCamera({ ...SCENE, pan: 22 }, 'left', baseURL!, async (page) => {
    await expect(page.getByTestId('framing')).toHaveText('Turn the phone a little to the left.', { timeout: 20_000 });
    await page.getByTestId('point-me').click();
    await expect(page.getByTestId('framing')).toBeHidden();
  });
});
