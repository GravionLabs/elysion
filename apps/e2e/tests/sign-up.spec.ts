import { type Browser, type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  USER_B,
  createBoard,
  deleteBoardsNamed,
  emailOf,
  expectAccessible,
  failOnCspViolation,
  login,
  openBoardList,
} from './helpers.js';
import { BASE_URL, KEYCLOAK_URL } from './stack.js';

/**
 * Sign-up from an invitation link (#957, ADR 0035): a person without an account opens a link, creates an account on its page,
 * signs in with it and lands on the board. Keycloak's own registration page stays closed, and an address that has an account (a
 * deactivated one too, #668) gets no second one. The account made here is removed again in `afterAll` with the service account
 * of the dev realm's `elysion-bff` (the client the BFF creates people with); its Elysion user stays, without any board.
 */
test.describe.configure({ mode: 'serial' });

const BOARD = 'E2E sign-up';
const NEW_EMAIL = `e2e-sign-up-${Date.now()}@example.com`;
const NEW_PASSWORD = 'e2e sign-up password';

let a: Page;
let link: string;

const dialog = (page: Page) => page.getByRole('dialog', { name: /^Share/ });

/** A browser context of its own that is not signed in. */
async function stranger(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  failOnCspViolation(page);
  return page;
}

/** A token of the BFF's service account (dev realm), which may manage users. */
async function serviceToken(): Promise<string> {
  const answer = await fetch(`${KEYCLOAK_URL}/realms/elysion/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: 'elysion-bff',
      client_secret: 'elysion-bff-dev-secret',
    }),
  });
  return ((await answer.json()) as { access_token: string }).access_token;
}

async function removeAccount(email: string): Promise<void> {
  const token = await serviceToken();
  const users = `${KEYCLOAK_URL}/admin/realms/elysion/users`;
  const headers = { authorization: `Bearer ${token}` };
  const found = (await (
    await fetch(`${users}?email=${encodeURIComponent(email)}&exact=true`, { headers })
  ).json()) as { id: string }[];
  for (const { id } of found) await fetch(`${users}/${id}`, { method: 'DELETE', headers });
}

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  await openBoardList(a);
  await createBoard(a, BOARD);
  await a.getByRole('button', { name: /^Share/ }).click();
  await dialog(a).locator('.invite-links select').first().selectOption('Editor');
  await dialog(a).getByRole('button', { name: 'Create link' }).click();
  const field = dialog(a).getByLabel('New link');
  await expect(field).toHaveValue(/\/invite\/[A-Za-z0-9_-]{20,}$/);
  link = await field.inputValue();
  await a.keyboard.press('Escape');
});

test.afterAll(async () => {
  await removeAccount(NEW_EMAIL).catch(() => undefined);
  if (a) {
    await openBoardList(a);
    await deleteBoardsNamed(a, BOARD);
  }
  await a?.context().close();
});

test("Keycloak's own registration page creates no account", async ({ browser }) => {
  const page = await stranger(browser);
  const query = new URLSearchParams({
    client_id: 'elysion-frontend',
    response_type: 'code',
    scope: 'openid',
    redirect_uri: `${BASE_URL}/`,
  });

  await page.goto(`${KEYCLOAK_URL}/realms/elysion/protocol/openid-connect/registrations?${query}`);

  await expect(page.locator('#kc-register-form')).toHaveCount(0);
  await expect(page.locator('#password-confirm')).toHaveCount(0);
  await expect(page.getByText(/registration not allowed/i)).toBeVisible();
  await page.context().close();
});

test('an address that has an account gets no second one', async ({ browser }) => {
  const page = await stranger(browser);
  await page.goto(link);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('First name').fill('Second');
  await page.getByLabel('Last name').fill('Account');
  await page.getByLabel('E-mail address').fill(emailOf(USER_B));
  await page.getByLabel('Password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page.getByText(/There is an account with this address already/)).toBeVisible();
  await expect(page.getByLabel('E-mail address')).toHaveAttribute('aria-invalid', 'true');
  await page.context().close();
});

test('a new person signs up from the link, signs in and opens the board', async ({ browser }) => {
  const page = await stranger(browser);
  await page.goto(link);
  await expect(
    page.getByRole('heading', { name: 'You have been invited to Elysion' }),
  ).toBeVisible();
  await expectAccessible(page, 'the page of an invitation link for somebody not signed in');

  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('First name').fill('Nora');
  await page.getByLabel('Last name').fill('Neu');
  await page.getByLabel('E-mail address').fill(NEW_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(NEW_PASSWORD);
  await expectAccessible(page, 'the sign-up form');
  await page.getByRole('button', { name: 'Create account' }).click();

  // Keycloak's login, with the new address filled in (the login hint).
  await expect(page.locator('#username')).toHaveValue(NEW_EMAIL);
  await page.fill('#password', NEW_PASSWORD);
  await page.click('#kc-login');

  await expect(page).toHaveURL(/\/board\/[0-9a-f-]+$/);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  expect(page.url()).not.toContain('invite');
  expect(page.url()).not.toContain('example.com');
  await page.context().close();
});
