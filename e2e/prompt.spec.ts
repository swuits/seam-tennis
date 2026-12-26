/** "Who won the point?", with a fake microphone that hears two rallies. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { chromium, expect, test } from '@playwright/test';

const RATE = 16_000;
/** Seconds at which the ball is struck: two rallies, then quiet. */
const STRIKES = [4, 5.2, 6.4, 7.6, 16, 17.2, 18.4];
const SECONDS = 60;

function microphoneFile(): string {
  const samples = new Int16Array(RATE * SECONDS);
  STRIKES.forEach((t) => {
    for (let i = 0; i < RATE * 0.03; i++) samples[Math.round(t * RATE) + i] = 30_000 * Math.exp(-i / 90) * Math.sin(i * 1.4);
  });
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + samples.byteLength, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(samples.byteLength, 40);
  const file = path.join(os.tmpdir(), `seam-e2e-${process.pid}-rallies.wav`);
  fs.writeFileSync(file, Buffer.concat([head, Buffer.from(samples.buffer)]));
  return file;
}

test.skip(({ isMobile }) => isMobile, 'the microphone is the same on both');

test('asks about both rallies in order, and a double tap scores only one', async ({ baseURL }) => {
  const file = microphoneFile();
  const browser = await chromium.launch({
    channel: 'chromium',
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', `--use-file-for-fake-audio-capture=${file}%noloop`],
  });
  try {
    const page = await (await browser.newContext({ baseURL, permissions: ['camera', 'microphone'] })).newPage();
    await page.goto('/match/new');
    await page.getByTestId('opponent-input').fill('Alex');
    await page.getByTestId('begin-match').click();

    await expect(page.getByText('Who won it?')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('prompt-me')).toHaveAttribute('aria-label', /won the point\. 15–0$/);
    await expect(page.getByText(/1 of 2 points to call/)).toBeVisible({ timeout: 20_000 });

    await page.getByTestId('prompt-me').dblclick({ delay: 20 });
    await expect(page.getByTestId('scoreboard')).toHaveAttribute('aria-label', /Game score 15 0/);
    await page.waitForTimeout(600);
    await page.getByTestId('prompt-opp').click();
    await expect(page.getByTestId('scoreboard')).toHaveAttribute('aria-label', /Game score 15 15/);
    await expect(page.getByText('Who won it?')).toBeHidden();
  } finally {
    await browser.close();
    fs.rmSync(file, { force: true });
  }
});
