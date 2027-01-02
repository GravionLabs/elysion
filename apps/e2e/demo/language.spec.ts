import { expect, test } from './fixtures.js';
import { createBoard, openDemo, userButton } from './helpers.js';

test('a switch to German keeps the page, and the choice is remembered', async ({ page }) => {
  await openDemo(page);
  const url = await createBoard(page, 'Demo language');
  const hash = new URL(url).hash;

  await userButton(page).click();
  await page.getByRole('menuitemradio', { name: 'Deutsch' }).click();

  await expect(page).toHaveURL(
    (address) => address.pathname === '/elysion/demo/de/' && address.hash === hash,
  );
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByText('Verbunden', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Demo zurücksetzen' })).toBeVisible();

  await page.goto('./');
  await expect(page).toHaveURL(/\/elysion\/demo\/de\//);
});
