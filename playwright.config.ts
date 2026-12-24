import { defineConfig, devices } from '@playwright/test';
import { checkoutPort } from './scripts/checkout-port.mjs';

const PORT = Number(process.env.E2E_PORT) || checkoutPort(__dirname);

/**
 * E2E tests run against the production web export (npm run build:web).
 * Chromium gets a fake camera + microphone so recording flows work headless.
 */
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;
/** Tests start as a returning player; e2e/welcome.spec.ts clears this to be a new one. */
const returningPlayer = {
  cookies: [],
  origins: [{ origin: new URL(baseURL).origin, localStorage: [{ name: 'seam-store-v1', value: JSON.stringify({ state: { settings: { onboarded: true } }, version: 1 }) }] }],
};

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL,
    storageState: returningPlayer,
    trace: 'retain-on-failure',
    channel: 'chromium',
    permissions: ['camera', 'microphone'],
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] },
  },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } } },
  ],
  // Set E2E_BASE_URL to test a deployed site (e.g. production) instead of the local build.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npx serve dist -l ${PORT} -s --no-port-switching`,
        port: PORT,
        // Never test a server we didn't start: it could be another checkout's build.
        reuseExistingServer: false,
      },
});
