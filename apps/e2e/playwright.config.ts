import { defineConfig, devices } from '@playwright/test';
import { BASE_URL } from './tests/stack.js';

// The specs that Firefox and WebKit run too (ADR 0030, amendment #1185): the main paths and what depends on the engine. Each
// signs in. All specs in all three browsers take about 12 minutes more, and the engines alone found no fault of the app, so
// a new spec runs in Chromium only unless it is entered here.
const CROSS_BROWSER_SPECS = [
  'accessibility',
  'collaboration',
  'dark-emoji',
  'drawing',
  'files',
  'image-drop',
  'io',
  'pdf-export',
  'reconnect',
  'sharing',
];
// Set by the run before a release only (`container.yml`): then Firefox and WebKit run all specs.
const otherBrowsers =
  process.env.E2E_ALL_BROWSERS === 'true'
    ? {}
    : { testMatch: CROSS_BROWSER_SPECS.map((name) => `**/${name}.spec.ts`) };

/**
 * Browser tests of the running stack (`docker compose up -d`, or `pnpm dev:stack`). They are not part of `pnpm test`.
 *
 * - `E2E_BASE_URL`: where the stack is (default: this checkout's stack, http://localhost unless ELYSION_PORT_OFFSET moves it, #890).
 * - `E2E_USER_A` / `E2E_USER_B`: two demo users (default dev1 and dev2; the password is the username). A Keycloak
 *   database that was imported before dev1 and dev2 existed has only `dev` and `guest`.
 * - `E2E_CHROME_PATH`: a Chromium to use instead of Playwright's own (`pnpm exec playwright install chromium`); it applies to the `chromium` project only.
 * - Three projects: `chromium`, `firefox` and `webkit` (#968). `--project=firefox` runs one; `pnpm exec playwright install firefox webkit` once.
 * - `chromium` runs all specs, `firefox` and `webkit` those of `CROSS_BROWSER_SPECS`; `E2E_ALL_BROWSERS=true` gives them all specs.
 */
export default defineConfig({
  testDir: './tests',
  // The tests of one file share one board and run in order; files do not share anything.
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  // A test that passed only on its retry fails the run in CI (#1108): the retry is there for its trace, not to hide it.
  failOnFlakyTests: !!process.env.CI,
  // In CI the run stops after 5 failed tests: a broken base made every pull request wait 30+ minutes for red
  // (the tests run to the end, each failure twice up to its timeout). Locally there is no limit.
  maxFailures: process.env.CI ? 5 : undefined,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  // Visual regression (#969, visual.spec.ts): the baselines are the Chromium ones, made on Linux, next to the spec.
  snapshotPathTemplate: '{testDir}/{testFileName}-snapshots/{arg}{ext}',
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions: process.env.E2E_CHROME_PATH
          ? { executablePath: process.env.E2E_CHROME_PATH, args: ['--no-sandbox'] }
          : {},
      },
    },
    {
      name: 'firefox',
      ...otherBrowsers,
      use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'webkit',
      ...otherBrowsers,
      use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } },
    },
  ],
});
