import { defineConfig, devices } from '@playwright/test';
import { BASE_URL } from './tests/stack.js';

/**
 * The browser test of an update (ADR 0037): a tab of the last release stays open while the services become the build of
 * the checkout. It starts on a release and not on one version, so it is not part of `pnpm test:browser`:
 * `bash scripts/side-by-side.sh <version> --tab` starts the release and runs it. Chromium only, and no retry: after the
 * first attempt the services are the checkout's.
 */
export default defineConfig({
  testDir: './update',
  workers: 1,
  timeout: 5 * 60_000,
  expect: { timeout: 15_000 },
  // In CI the job `side-by-side` of container.yml uploads the report of a failed run.
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: BASE_URL,
        viewport: { width: 1280, height: 800 },
        launchOptions: process.env.E2E_CHROME_PATH
          ? { executablePath: process.env.E2E_CHROME_PATH, args: ['--no-sandbox'] }
          : {},
      },
    },
  ],
});
