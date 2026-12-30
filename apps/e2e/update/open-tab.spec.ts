import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  boardElements,
  canvasSynced,
  compose,
  createBoard,
  deleteBoardsNamed,
  drawRectangle,
  login,
  openBoard,
  openBoardList,
  waitForApi,
} from '../tests/helpers.js';

/**
 * A tab opened before an update goes on working after it (ADR 0037). The stack runs the last release when the test
 * starts (`bash scripts/side-by-side.sh <version> --tab`, which also sets the `*_VERSION` variables of
 * docker-compose.versions.yml to it); the test switches the four services to the images of the checkout.
 */
const BOARD = 'E2E open tab';
const SERVICES = ['bff', 'realtime', 'business-backend', 'frontend'];
const FILES = ['-f', 'docker-compose.yml', '-f', 'docker-compose.versions.yml'];
/** The tag `scripts/side-by-side.sh` builds the images of the checkout with. */
const CHECKOUT = Object.fromEntries(
  ['BFF', 'REALTIME', 'BUSINESS_BACKEND', 'FRONTEND'].map((name) => [
    `${name}_VERSION`,
    'candidate',
  ]),
);

const ids = async (page: Page) => (await boardElements(page)).map((element) => element.id).sort();

test('a tab of the last release edits and saves on the services of the checkout', async ({
  browser,
}) => {
  const old = await login(browser, USER_A);
  await openBoardList(old);
  const url = await createBoard(old, BOARD);
  await canvasSynced(old);
  await drawRectangle(old, 320, 150);
  await expect.poll(async () => (await ids(old)).length).toBe(1);
  // Gone with a reload of the page.
  await old.evaluate(() => {
    document.body.dataset.e2eSameDocument = '';
  });

  // Stopped first, so that the tab is seen to lose the connection before it is seen to have it again.
  await compose([...FILES, 'stop', ...SERVICES]);
  await expect(old.getByText('Connected', { exact: true })).toHaveCount(0, { timeout: 30_000 });
  await compose([...FILES, 'up', '-d', '--no-build', '--no-deps', ...SERVICES], CHECKOUT);
  await waitForApi();
  await expect(old.getByText('Connected', { exact: true })).toBeVisible({ timeout: 90_000 });

  await drawRectangle(old, 320, 350);
  await expect.poll(async () => (await ids(old)).length).toBe(2);
  const fromOld = await ids(old);

  const fresh = await login(browser, USER_A);
  await openBoard(fresh, url);
  await expect.poll(() => ids(fresh), { timeout: 60_000 }).toEqual(fromOld);
  await drawRectangle(fresh, 520, 350);
  await expect.poll(async () => (await ids(fresh)).length).toBe(3);
  const all = await ids(fresh);
  await expect.poll(() => ids(old), { timeout: 60_000 }).toEqual(all);
  await expect(old.locator('body[data-e2e-same-document]')).toBeAttached();

  await old.context().close();
  await fresh.context().close();
  // The realtime service keeps an open board in memory: after a restart it has only what was stored.
  await compose([...FILES, 'restart', 'realtime'], CHECKOUT);
  const later = await login(browser, USER_A);
  await openBoard(later, url);
  await expect.poll(() => ids(later), { timeout: 60_000 }).toEqual(all);

  await openBoardList(later);
  await deleteBoardsNamed(later, BOARD);
  await later.context().close();
});
