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

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Note options' });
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

test('the bar sizes the text, duplicates and deletes, and Undo takes each back', async () => {
  const live = async (type: string) =>
    (await boardElements(a)).filter((element) => element.type === type);
  const sizes = async () => (await live('text')).map((element) => element.fontSize);

  await selectAll(a);
  const notes = (await live('rectangle')).length;
  await bar(a).getByRole('button', { name: 'Text size XL' }).click();
  await expect.poll(sizes).toEqual(Array(notes).fill(36));
  await expect(bar(a).getByRole('button', { name: 'Text size XL' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  for (const text of await live('text')) {
    const card = (await live('rectangle')).find((element) => element.id === text.containerId)!;
    expect(text.x + text.width / 2).toBeCloseTo(card.x + card.width / 2, 0);
    expect(text.y + text.height / 2).toBeCloseTo(card.y + card.height / 2, 0);
    expect(text.height).toBeCloseTo(41.4, 0); // one line of 36 px, laid out again: it was 23 in the size M
    expect(text.height).toBeLessThan(card.height);
  }
  await a.getByTestId('elysion-undo').click();
  await expect.poll(sizes).toEqual(Array(notes).fill(20));

  await selectAll(a);
  await bar(a).getByRole('button', { name: 'Duplicate' }).click();
  await expect.poll(async () => (await live('rectangle')).length).toBe(notes * 2);
  // The copies are the selection: Delete takes them and leaves the first ones.
  await bar(a).getByRole('button', { name: 'Delete' }).click();
  await expect.poll(async () => (await live('rectangle')).length).toBe(notes);
  await expect(bar(a)).toHaveCount(0);
  // The keyboard is on the canvas: its shortcut undoes the deletion without another click.
  await a.keyboard.press('Control+z');
  await expect.poll(async () => (await live('rectangle')).length).toBe(notes * 2);
});

test('the bar fits a canvas of 390 px', async () => {
  await a.setViewportSize({ width: 390, height: 800 });
  await a.getByTestId('elysion-tool-sticky').click();
  await expect(bar(a)).toBeVisible();
  const canvas = (await a.locator('elysion-canvas').boundingBox())!;
  const box = (await bar(a).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(canvas.x);
  expect(box.x + box.width).toBeLessThanOrEqual(canvas.x + canvas.width);
  // No button reaches out of the bar.
  for (const button of await bar(a).getByRole('button').all()) {
    const inner = (await button.boundingBox())!;
    expect(inner.x).toBeGreaterThanOrEqual(box.x);
    expect(inner.x + inner.width).toBeLessThanOrEqual(box.x + box.width);
    expect(inner.y + inner.height).toBeLessThanOrEqual(box.y + box.height);
  }
  await a.setViewportSize({ width: 1280, height: 800 });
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
