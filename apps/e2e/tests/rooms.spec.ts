import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  USER_B,
  boardCard,
  createBoard,
  deleteBoardsNamed,
  deleteRoomsNamed,
  emailOf,
  login,
  openBoardList,
  roomLinks,
} from './helpers.js';

/**
 * Rooms (#715): a room is a shared space for boards. User A makes one, shares it with user B as an editor and makes
 * a board in it; B sees the room and the board; A moves the board out, and B loses it. Deleting the room leaves
 * its boards.
 */
test.describe.configure({ mode: 'serial' });

const ROOM = 'E2E room';
const IN_ROOM = 'E2E room board';
const LEFT_IN_ROOM = 'E2E room board two';
// Sixty characters: longer than the 220 px column of the sidebar can hold.
const LONG_ROOM = 'E2E long room name '.padEnd(60, '-');

let a: Page;
let b: Page;
let roomPath: string;

const roomLink = (page: Page) =>
  page
    .getByRole('navigation', { name: 'Rooms' })
    .getByRole('link', { name: new RegExp(`^${ROOM} \\d+$`) });

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  b = await login(browser, USER_B);
});

test.afterAll(async () => {
  // Leave nothing behind: the room (if a test failed before it) and the boards.
  if (a) {
    await openBoardList(a);
    if (await roomLink(a).count()) {
      await roomLink(a).click();
      await a.getByRole('button', { name: 'Delete room' }).click();
      await a.getByRole('alertdialog').getByRole('button', { name: 'Delete room' }).click();
      await expect(roomLink(a)).toHaveCount(0);
    }
    await deleteRoomsNamed(a, LONG_ROOM);
    await openBoardList(a);
    for (const name of [IN_ROOM, LEFT_IN_ROOM]) {
      await deleteBoardsNamed(a, name);
    }
  }
  await a?.context().close();
  await b?.context().close();
});

test('a room is made, shared with a second person and holds a board', async () => {
  await openBoardList(a);
  await a.getByRole('button', { name: '+ New room' }).click();
  await a.getByRole('textbox', { name: 'Room name' }).fill(ROOM);
  await a.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(roomLink(a)).toBeVisible();
  await roomLink(a).click();
  await expect(a.getByRole('heading', { name: ROOM })).toBeVisible();
  roomPath = new URL(a.url()).pathname;

  await a.getByRole('button', { name: 'Members' }).click();
  await a.getByRole('combobox', { name: 'Person' }).fill(emailOf(USER_B));
  await a.getByLabel('Role of the new member').selectOption('Editor');
  await a.getByRole('button', { name: 'Add', exact: true }).first().click();
  await expect(a.getByRole('dialog').getByText(emailOf(USER_B))).toBeVisible();
  await a.getByRole('button', { name: 'Close' }).click();

  await createBoard(a, IN_ROOM);
  await openBoardList(a, roomPath);
  await expect(boardCard(a, IN_ROOM)).toBeVisible();
});

test('the second person sees the room and its board', async () => {
  await openBoardList(b);
  await expect(roomLink(b)).toBeVisible();
  await roomLink(b).click();
  await expect(boardCard(b, IN_ROOM)).toBeVisible();
});

test('a board moved out of the room is gone for the second person', async () => {
  await openBoardList(a, roomPath);
  await a.getByRole('button', { name: `Move the board ${IN_ROOM} to a room` }).click();
  await a.getByRole('menuitem', { name: 'Remove from room' }).click();
  await expect(boardCard(a, IN_ROOM)).toHaveCount(0);

  await openBoardList(b);
  await expect(roomLink(b)).toBeVisible();
  await expect(b.getByText(IN_ROOM, { exact: true })).toHaveCount(0);
});

test('deleting the room leaves its boards, without the room', async () => {
  await openBoardList(a, roomPath);
  await createBoard(a, LEFT_IN_ROOM);
  await openBoardList(a, roomPath);
  await a.getByRole('button', { name: 'Delete room' }).click();
  await a.getByRole('alertdialog').getByRole('button', { name: 'Delete room' }).click();
  await expect(roomLink(a)).toHaveCount(0);

  await openBoardList(a, '/rooms/none');
  await expect(boardCard(a, LEFT_IN_ROOM)).toBeVisible();
  await expect(boardCard(a, IN_ROOM)).toBeVisible();

  await openBoardList(b);
  await expect(roomLink(b)).toHaveCount(0);
  await expect(b.getByText(LEFT_IN_ROOM, { exact: true })).toHaveCount(0);
});

test('a long room name stays inside the sidebar and is cut with its count in view', async () => {
  expect(LONG_ROOM).toHaveLength(60);
  const previous = a.viewportSize() ?? { width: 1280, height: 800 };
  await a.setViewportSize({ width: 1280, height: 800 });
  await openBoardList(a);
  await a.getByRole('button', { name: '+ New room' }).click();
  await a.getByRole('textbox', { name: 'Room name' }).fill(LONG_ROOM);
  await a.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(roomLinks(a, LONG_ROOM)).toBeVisible();

  const nav = a.getByRole('navigation', { name: 'Rooms' });
  const navBox = await nav.boundingBox();
  expect(navBox).not.toBeNull();
  const inside = async (locator: ReturnType<typeof a.locator>) => {
    const box = await locator.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(navBox!.x - 0.5);
    expect(box!.x + box!.width).toBeLessThanOrEqual(navBox!.x + navBox!.width + 0.5);
  };
  // The entry, its count and the button stay inside the column.
  await inside(roomLinks(a, LONG_ROOM));
  await inside(roomLinks(a, LONG_ROOM).locator('.entry-count'));
  await inside(a.getByRole('button', { name: '+ New room' }));
  // The whole name is the tooltip, and the accessible name is the full text.
  await expect(roomLinks(a, LONG_ROOM).locator('.entry-name')).toHaveAttribute('title', LONG_ROOM);
  await expect(roomLinks(a, LONG_ROOM).locator('.entry-count')).toBeVisible();

  // On a phone the chips scroll inside their row; the page does not scroll sideways.
  await a.setViewportSize({ width: 390, height: 800 });
  await openBoardList(a);
  await expect(roomLinks(a, LONG_ROOM)).toBeVisible();
  const overflow = await a.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  await a.setViewportSize(previous);
  await deleteRoomsNamed(a, LONG_ROOM);
});
