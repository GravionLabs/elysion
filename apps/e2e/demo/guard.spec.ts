import { expect, test } from './fixtures.js';

/** The checks of `fixtures.ts` themselves: each of these tests has to fail at its end. */
const cases: [string, string][] = [
  [
    'a call the demo backend does not know',
    "console.error('demo-backend: no route for GET /api/x')",
  ],
  ['an uncaught error', "setTimeout(() => { throw new Error('boom') })"],
  ['a request to the API', "fetch('../api/boards').catch(() => {})"],
  ['a request for the login configuration', "fetch('auth-config.json').catch(() => {})"],
  ['a request to another origin', "fetch('http://localhost:9/').catch(() => {})"],
];

for (const [what, script] of cases) {
  test(`fails on ${what}`, async ({ page }) => {
    test.fail();
    await page.goto('./');
    await expect(page.getByRole('navigation', { name: 'Rooms' })).toBeVisible();
    await page.evaluate(script);
    // The event comes after the script: something that follows it in the page has to arrive first.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  });
}
