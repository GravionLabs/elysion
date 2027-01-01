import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  USER_B,
  boardElements,
  createBoard,
  deleteBoardsNamed,
  elementCount,
  emailOf,
  expectAccessible,
  login,
  openBoard,
  openBoardList,
  openBoardMenu,
} from './helpers.js';

/**
 * The bar of selected sticky notes (#1283): it stands for Excalidraw's property panel, recolors all selected notes in one
 * step of Undo, and the other person sees it.
 */
test.describe.configure({ mode: 'serial' });

const BOARD = 'E2E sticky bar';
const YELLOW = '#f3d577';

let a: Page;
let b: Page;

const papers = async (page: Page) =>
  (await boardElements(page))
    .filter((element) => element.type === 'rectangle')
    .map((element) => element.backgroundColor);

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Note color' });
// A part of Excalidraw's panel: its section itself has no size, so it never counts as visible.
const panel = (page: Page) => page.getByRole('group', { name: 'Stroke width' });

/** Selects everything: a click on the board first, as Excalidraw hears its shortcuts only while the canvas has the focus. */
async function selectAll(page: Page): Promise<void> {
  const box = (await page.locator('elysion-canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 60);
  await page.keyboard.press('Control+a');
}

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  b = await login(browser, USER_B);
  await openBoardList(a);
  const boardUrl = await createBoard(a, BOARD);
  await a.getByRole('button', { name: /^Share/ }).click();
  await a.getByRole('combobox', { name: 'Person' }).fill(emailOf(USER_B));
  await a.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(a.getByText(emailOf(USER_B))).toBeVisible();
  await a.keyboard.press('Escape');
  await openBoard(b, boardUrl);
  await openBoard(a, boardUrl);
});

test.afterAll(async () => {
  if (a) {
    await openBoardList(a);
    await deleteBoardsNamed(a, BOARD);
  }
  await a?.context().close();
  await b?.context().close();
});

test('two notes are recolored from the bar, the other person sees it, and one Undo takes it back', async () => {
  // Two notes, the second dragged aside: both are made in the middle of the view.
  await a.getByTestId('elysion-tool-sticky').click();
  await expect.poll(() => elementCount(a)).toBe(2);
  const box = (await a.locator('elysion-canvas').boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await a.mouse.move(middle.x - 60, middle.y - 40);
  await a.mouse.down();
  await a.mouse.move(middle.x - 320, middle.y - 40, { steps: 8 });
  await a.mouse.up();
  await a.getByTestId('elysion-tool-sticky').click();
  await expect.poll(() => elementCount(a)).toBe(4);
  await expect(bar(a)).toBeVisible();

  await selectAll(a);
  await expect(bar(a)).toBeVisible();
  await expect(panel(a)).toBeHidden();
  await expectAccessible(a, 'the bar of selected notes');

  await bar(a).getByRole('button', { name: 'Blue' }).click();
  await expect(bar(a).getByRole('button', { name: 'Blue' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect
    .poll(async () => (await papers(a)).filter((color) => color !== YELLOW))
    .toHaveLength(2);
  const blue = (await papers(a))[0];
  await expect.poll(() => papers(b)).toEqual([blue, blue]);

  await a.getByTestId('elysion-undo').click();
  await expect.poll(() => papers(a)).toEqual([YELLOW, YELLOW]);
  await expect.poll(() => papers(b)).toEqual([YELLOW, YELLOW]);
});

test('More options shows the panel, and the bar comes back for the next selection', async () => {
  await selectAll(a);
  await bar(a).getByRole('button', { name: 'More options' }).click();
  await expect(panel(a)).toBeVisible();
  await expect(bar(a)).toHaveCount(0);

  await a.getByTestId('elysion-tool-sticky').click();
  await expect(bar(a)).toBeVisible();
  await expect(panel(a)).toBeHidden();
  await expectAccessible(a, 'the bar of one note');
});

test('the bar is accessible in the dark theme', async () => {
  await openBoardMenu(a);
  await a.getByRole('button', { name: 'Switch to the dark theme' }).click();
  await expect(a.locator('elysion-canvas')).toHaveAttribute('theme', 'dark');
  await a.keyboard.press('Escape');
  await a.getByTestId('elysion-tool-sticky').click();
  await expect(bar(a)).toBeVisible();
  await expectAccessible(a, 'the bar of one note, dark theme');
});
