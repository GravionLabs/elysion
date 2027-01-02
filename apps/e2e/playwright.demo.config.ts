import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_DEMO_PORT ?? 4390);

/**
 * The browser tests of the built demo (ADR 0041): a static server below a sub-path, no container and no stack, Chromium
 * only. Build first: `pnpm --filter @elysion/frontend build:demo`. `E2E_DEMO_PORT` moves the server (default 4390),
 * `E2E_CHROME_PATH` names another Chromium.
 */
export default defineConfig({
  testDir: './demo',
  // Each test has its own browser context, and so its own storage.
  fullyParallel: true,
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  failOnFlakyTests: !!process.env.CI,
  maxFailures: process.env.CI ? 5 : undefined,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  webServer: {
    command: `node demo/serve.mjs ${PORT}`,
    url: `http://127.0.0.1:${PORT}/elysion/demo/`,
    reuseExistingServer: false,
  },
  use: {
    baseURL: `http://127.0.0.1:${PORT}/elysion/demo/`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        locale: 'en-US',
        launchOptions: process.env.E2E_CHROME_PATH
          ? { executablePath: process.env.E2E_CHROME_PATH, args: ['--no-sandbox'] }
          : {},
      },
    },
  ],
});
