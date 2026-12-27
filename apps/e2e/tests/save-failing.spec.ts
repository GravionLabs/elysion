import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  canUseCompose,
  compose,
  createBoard,
  deleteBoardsNamed,
  elementCount,
  glide,
  login,
  openBoardList,
} from './helpers.js';

/**
 * A board whose save keeps failing (#1091, #1119): the business backend is stopped while a person draws. The connection to the
 * board stays up, the page says that the changes are not being stored, and once the backend is back it says they are.
 *
 * It stops a container of the stack the tests run against, so it is skipped where that is not allowed (`E2E_NO_COMPOSE`).
 */
test.skip(!canUseCompose, 'E2E_NO_COMPOSE is set: the stack is not ours to stop');

const BOARD = 'E2E save failing';

let a: Page;

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  await openBoardList(a);
  await createBoard(a, BOARD);
});

test.afterAll(async () => {
  await compose(['start', 'business-backend']).catch(() => undefined);
  if (a) {
    // The backend takes a moment to answer after its start: the list is loaded again until the board is gone.
    await expect(async () => {
      await openBoardList(a);
      await deleteBoardsNamed(a, BOARD);
    }).toPass({ timeout: 90_000 });
  }
  await a?.context().close();
});

test('the page says that changes are not stored while the business backend is down', async () => {
  // Three failed saves and then the retries, up to 30 s apart, take longer than a test usually gets.
  test.setTimeout(240_000);
  const notStored = a.getByText('Changes to this board are not being stored at the moment.');

  await compose(['stop', 'business-backend']);
  try {
    const box = (await a.locator('elysion-canvas').boundingBox())!;
    await a.getByTestId('elysion-tool-rectangle').click();
    await a.mouse.move(box.x + 320, box.y + 150);
    await a.mouse.down();
    await glide(a, { x: box.x + 320, y: box.y + 150 }, { x: box.x + 380, y: box.y + 190 }, 5);
    await a.mouse.up();
    expect(await elementCount(a)).toBe(1);

    await expect(notStored).toBeVisible({ timeout: 60_000 });
    await expect(a.getByText('Connected', { exact: true })).toBeVisible();
  } finally {
    await compose(['start', 'business-backend']);
  }

  await expect(a.getByText('Changes to this board are stored again.')).toBeVisible({
    timeout: 120_000,
  });
  await expect(notStored).toHaveCount(0);
});
