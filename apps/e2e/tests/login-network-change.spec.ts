import { type Browser, expect, test } from '@playwright/test';
import { USER_A, login } from './helpers.js';

/**
 * `login` after a spec that started a container again: Docker changes the network of the host and Chromium drops the app's
 * scripts with ERR_NETWORK_CHANGED. Playwright cannot abort a request with that error, so the test aborts it with another one
 * and gives the request the text Chromium reports.
 */
function dropFirstScript(browser: Browser, errorText: string) {
  const seen = { scripts: 0 };
  const dropping = {
    newContext: async (...args: Parameters<Browser['newContext']>) => {
      const context = await browser.newContext(...args);
      await context.route(/\/main-[^/]*\.js$/, async (route) => {
        seen.scripts += 1;
        if (seen.scripts > 1) return route.continue();
        // Only this request reports the network change: a new load aborts others, which `login` must not count.
        route.request().failure = () => ({ errorText });
        await route.abort();
      });
      return context;
    },
  } as Browser;
  return { dropping, seen };
}

test('a login whose script is dropped by a network change opens the app again', async ({
  browser,
}) => {
  const { dropping, seen } = dropFirstScript(browser, 'net::ERR_NETWORK_CHANGED');
  const page = await login(dropping, USER_A);
  await expect(page.getByRole('button', { name: USER_A, exact: true })).toBeVisible();
  expect(seen.scripts).toBeGreaterThan(1);
  await page.context().close();
});
