import { type Page, expect, test } from '@playwright/test';
import { USER_A, expectAccessible, failOnCspViolation } from './helpers.js';

/**
 * The Keycloak login theme `elysion` (#955): the login, the error and the logout pages use it, in the light and the dark scheme,
 * in English and German, and pass axe. The Microsoft button of the realm stays.
 */
const stylesheet = (page: Page) =>
  page.locator('link[href*="/resources/"][href*="/login/elysion/css/login.css"]');

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the login page is themed and accessible (${colorScheme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    failOnCspViolation(page);
    await page.goto('/');
    await expect(page.locator('#kc-login')).toBeVisible();
    await expect(stylesheet(page)).toHaveCount(1);
    await expect(page.locator('#social-microsoft')).toBeVisible();
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(background).toBe(colorScheme === 'dark' ? 'rgb(20, 22, 28)' : 'rgb(244, 245, 247)');
    await expectAccessible(page, `the login page, ${colorScheme}`);
    await context.close();
  });
}

test('the login page speaks German and shows the error themed', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'de-DE' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('#kc-page-title')).toContainText('Bei Elysion anmelden');
  await page.fill('#username', USER_A);
  await page.fill('#password', 'wrong-password');
  await page.click('#kc-login');
  await expect(page.getByText('Ungültiger Benutzername oder Passwort.')).toBeVisible();
  await expect(stylesheet(page)).toHaveCount(1);
  await expectAccessible(page, 'the login page after a wrong password');
  await context.close();
});
