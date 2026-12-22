import { defineConfig, devices } from '@playwright/test';

/**
 * E2E tests run against the production web export (npm run build:web).
 * Chromium gets a fake camera + microphone so recording flows work headless.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:4173',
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
        command: 'npx serve dist -l 4173 -s',
        port: 4173,
        reuseExistingServer: true,
      },
});
