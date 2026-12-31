import { expect, test } from '@playwright/test';
import { USER_A, login, openBoardList } from './helpers.js';

/**
 * A part of the app that cannot be loaded (#1241): after an update the files of the old build are gone, and nginx answers with
 * `index.html`. The page says so and offers **Reload**, which opens the page the person wanted.
 */
test('a page whose part cannot be loaded offers a reload, which opens it', async ({ browser }) => {
  const page = await login(browser, USER_A);
  try {
    await openBoardList(page);
    // From here on every script that is asked for is a part that was not loaded yet.
    await page.route('**/*.js', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Elysion</title>' }),
    );

    await page.getByRole('button', { name: USER_A, exact: true }).click();
    await page.getByRole('menuitem', { name: 'Access tokens' }).click();

    const message = page.getByRole('status').filter({ hasText: 'A part of Elysion' });
    await expect(message).toContainText(
      'A part of Elysion could not be loaded. It may have been updated.',
    );
    // The page the person was on is still there.
    await expect(page.getByRole('navigation', { name: 'Rooms' })).toBeVisible();

    await page.unroute('**/*.js');
    await message.getByRole('button', { name: 'Reload' }).press('Enter');

    await expect(page).toHaveURL(/\/settings\/tokens$/);
    await expect(page.getByRole('heading', { name: 'Access tokens', level: 1 })).toBeVisible();
    await expect(message).toHaveCount(0);
  } finally {
    await page.context().close();
  }
});
