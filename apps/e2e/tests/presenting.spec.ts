import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  USER_B,
  canvasSynced,
  createBoard,
  deleteBoardsNamed,
  elementCount,
  emailOf,
  glide,
  login,
  nextFrames,
  openBoard,
  openBoardList,
  pan,
  view,
} from './helpers.js';

/**
 * Following and presenting (#848), with two people on one board: A presents and pans, B's view follows; B steps out with
 * Esc and stays where it is; "Bring everyone to me" moves B once. The canvas is drawn on a `<canvas>`, so the view is read
 * from the dots of the grid, which the canvas lays out from the scroll and zoom (`--grid-offset-*`, `--grid-spacing`).
 */
test.describe.configure({ mode: 'serial' });

const BOARD = 'E2E presenting';

let a: Page;
let b: Page;

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  b = await login(browser, USER_B);
});

test.afterAll(async () => {
  if (a) {
    await openBoardList(a);
    await deleteBoardsNamed(a, BOARD);
  }
  await a?.context().close();
  await b?.context().close();
});

/**
 * Waits until `to` has whatever `from` sent before, its view among it: `from` draws a rectangle and `to` gets it (the server
 * passes on what one connection sends in order). The check that `to` has not moved means something only after that.
 */
async function caughtUp(from: Page, to: Page): Promise<void> {
  const count = await elementCount(to);
  const box = (await from.locator('elysion-canvas').boundingBox())!;
  const start = { x: box.x + 720, y: box.y + 200 };
  await from.getByTestId('elysion-tool-rectangle').click();
  await from.mouse.move(start.x, start.y);
  await from.mouse.down();
  await glide(from, start, { x: start.x + 60, y: start.y + 40 }, 5);
  await from.mouse.up();
  await expect.poll(() => elementCount(to)).toBe(count + 1);
  await nextFrames(to);
}

const menuItem = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'Present', exact: true }).click();
  await page.getByRole('menuitem', { name }).click();
};

test('a board shared with a second person, who is on it', async () => {
  // Before A's app loads, so that the canvas's timers run on Playwright's clock (the next test moves it).
  await a.clock.install();
  await openBoardList(a);
  const url = await createBoard(a, BOARD);
  await a.getByRole('button', { name: /^Share/ }).click();
  await a.getByRole('combobox', { name: 'Person' }).fill(emailOf(USER_B));
  await a.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(a.getByText(emailOf(USER_B))).toBeVisible();
  await a.keyboard.press('Escape');

  await openBoard(b, url);
  // The avatars are buttons: "Follow <name>".
  await expect(a.getByRole('button', { name: `Follow ${USER_B}` })).toBeVisible();
  await expect(b.getByRole('button', { name: `Follow ${USER_A}` })).toBeVisible();
});

test('B follows A by a click on the avatar, and stops with Esc', async () => {
  await b.getByRole('button', { name: `Follow ${USER_A}` }).click();
  await expect(b.getByRole('status').filter({ hasText: 'Following' })).toHaveText(
    `Following ${USER_A} — Esc to stop`,
  );

  await pan(a, 313);
  await expect.poll(() => view(b)).toBe(await view(a));

  await b.keyboard.press('Escape');
  await expect(b.getByRole('status').filter({ hasText: 'Following' })).toHaveCount(0);
  const stayed = await view(b);
  await pan(a, 313);
  await caughtUp(a, b);
  expect(await view(b)).toBe(stayed);
});

test('A presents, B follows without asking, steps out and comes back', async () => {
  // 1.5 s after its first sync, a canvas removes a presentation of its person that no other tab of them keeps alive, also
  // one this tab has started in that time. A presents after that check: the sync starts the timer, the clock runs it.
  await canvasSynced(a);
  await a.clock.runFor(1500);
  await menuItem(a, 'Start presenting');
  await expect(a.getByRole('status').filter({ hasText: 'You are presenting' })).toBeVisible();
  await expect(b.getByRole('status').filter({ hasText: 'Following' })).toHaveText(
    `Following ${USER_A} — Esc to stop`,
  );

  await pan(a, 413);
  await expect.poll(() => view(b)).toBe(await view(a));

  await b.keyboard.press('Escape');
  await expect(b.getByRole('button', { name: 'Follow presenter' })).toBeVisible();
  const stayed = await view(b);
  await pan(a, 313);
  await caughtUp(a, b);
  expect(await view(b)).toBe(stayed);

  await b.getByRole('button', { name: 'Follow presenter' }).click();
  await expect.poll(() => view(b)).toBe(await view(a));
});

test('A ends the presentation: nobody follows any more', async () => {
  await menuItem(a, 'Stop presenting');

  await expect(b.getByRole('status').filter({ hasText: 'Following' })).toHaveCount(0);
  await expect(b.getByRole('button', { name: 'Follow presenter' })).toHaveCount(0);
  const stayed = await view(b);
  await pan(a, 313);
  await caughtUp(a, b);
  expect(await view(b)).toBe(stayed);
});

test('"Bring everyone to me" moves B once, without following', async () => {
  await pan(a, 513);
  await menuItem(a, 'Bring everyone to me');

  await expect.poll(() => view(b)).toBe(await view(a));
  await expect(b.getByRole('status').filter({ hasText: 'Following' })).toHaveCount(0);
  const stayed = await view(b);
  await pan(a, 313);
  await caughtUp(a, b);
  expect(await view(b)).toBe(stayed);
});
