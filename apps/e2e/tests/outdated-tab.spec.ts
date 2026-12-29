import { type Page, type WebSocketRoute, expect, test } from '@playwright/test';
import {
  USER_A,
  createBoard,
  deleteBoardsNamed,
  elementCount,
  expectAccessible,
  glide,
  login,
  openBoard,
  openBoardList,
  usablePage,
} from './helpers.js';

/**
 * A tab that is too old for the realtime service (ADR 0037, area 4). The service refuses nobody today, so the connection is
 * closed with 4410 in the browser: the page offers a reload at once, the tab does not connect again, and what was drawn after
 * the close is on the board after the reload.
 */
const BOARD = 'E2E outdated tab';

let page: Page;
let boardUrl: string;

test.beforeAll(async ({ browser }) => {
  page = await login(browser, USER_A);
  await openBoardList(page);
  boardUrl = await createBoard(page, BOARD);
});

test.afterAll(async () => {
  if (!page) return;
  const cleaner = await usablePage(page);
  await openBoardList(cleaner);
  await deleteBoardsNamed(cleaner, BOARD);
  await cleaner.context().close();
});

test('a tab that is too old asks for a reload and keeps what was drawn', async () => {
  const connections: { tab: WebSocketRoute; server: WebSocketRoute }[] = [];
  await page.routeWebSocket(/\/yjs\?/, (tab) => {
    connections.push({ tab, server: tab.connectToServer() });
  });
  await openBoard(page, boardUrl);
  expect(connections).toHaveLength(1);
  expect(new URL(connections[0].tab.url()).searchParams.get('protocol')).toBe('1');

  // The tab's side first: the end of the other side would be handed to it with a code of its own.
  await connections[0].tab.close({ code: 4410, reason: 'Elysion was updated: reload the page' });
  await connections[0].server.close();

  await expect(page.getByText(/Elysion was updated\. Reload the page/)).toBeVisible();
  const box = (await page.locator('elysion-canvas').boundingBox())!;
  await page.getByTestId('elysion-tool-rectangle').click();
  await page.mouse.move(box.x + 320, box.y + 200);
  await page.mouse.down();
  await glide(page, { x: box.x + 320, y: box.y + 200 }, { x: box.x + 400, y: box.y + 260 }, 5);
  await page.mouse.up();
  expect(await elementCount(page)).toBe(1);
  await expect(
    page.getByText(/Your changes are saved on this device and sent after the reload/),
  ).toBeVisible();
  await expect(page.getByText(/Working offline/)).toHaveCount(0);
  await expectAccessible(page, 'the bar of a tab that is too old');

  // A signal that starts a waiting attempt at once: there is none.
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByRole('button', { name: 'Reload', exact: true }).press('Enter');

  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await expect.poll(() => elementCount(page), { timeout: 30_000 }).toBe(1);
  expect(connections).toHaveLength(2); // the first one, and the one after the reload
  await expect(page.getByText(/Elysion was updated/)).toHaveCount(0);
});
