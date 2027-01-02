import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  USER_B,
  boardElements,
  createBoard,
  deleteBoardsNamed,
  emailOf,
  login,
  openBoard,
  openBoardList,
  pan,
} from './helpers.js';

/**
 * Stamps (#1369) in the real Excalidraw: one person puts them on the board and another sees them, the view still moves while
 * stamping, and the button and its menu fit a narrow window. The tests run in order on one board.
 */
test.describe.configure({ mode: 'serial' });

const BOARD = 'E2E stamps';

let a: Page;
let b: Page;

/** The stamps on the board: what they show and where their center is. */
const stamps = async (page: Page) =>
  (await boardElements(page))
    .filter((element) => element.type === 'text')
    .map((element) => ({
      text: element.text,
      x: Math.round(element.x + element.width / 2),
      y: Math.round(element.y + element.height / 2),
    }));

const stampButton = (page: Page) => page.getByTestId('elysion-tool-stamp');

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
  await openBoard(a, boardUrl);
  await openBoard(b, boardUrl);
});

test.afterAll(async () => {
  if (a) {
    await openBoardList(a);
    await deleteBoardsNamed(a, BOARD);
  }
  await a?.context().close();
  await b?.context().close();
});

test('one person puts two stamps on the board and the other sees them', async () => {
  const box = (await a.locator('elysion-canvas').boundingBox())!;
  await a.getByTestId('elysion-stamp-choose').click();
  await a.getByRole('menuitemradio', { name: 'Rocket' }).click();
  await expect(stampButton(a)).toHaveAttribute('aria-pressed', 'true');

  await a.mouse.click(box.x + 400, box.y + 200);
  await a.mouse.click(box.x + 700, box.y + 300);

  await expect.poll(() => stamps(b)).toHaveLength(2);
  const [first, second] = await stamps(b);
  expect([first.text, second.text]).toEqual(['🚀', '🚀']);
  // At 100 % the centers are as far apart as the clicks.
  expect(Math.abs(second.x - first.x - 300)).toBeLessThanOrEqual(1);
  expect(Math.abs(second.y - first.y - 100)).toBeLessThanOrEqual(1);
});

test('the wheel and the space key move the view while stamping, without a stamp', async () => {
  await pan(a, 130);
  await a.keyboard.down('Space');
  await a.mouse.down();
  await a.mouse.up();
  await a.keyboard.up('Space');
  await expect(stampButton(a)).toHaveAttribute('aria-pressed', 'true');

  // The stamp of Enter comes after what the press would have made.
  await a.keyboard.press('Enter');
  await expect.poll(() => stamps(b)).toHaveLength(3);
});

test('after Escape a stamp is selected, moved and deleted like any element', async () => {
  await a.keyboard.press('Escape');
  await expect(stampButton(a)).toHaveAttribute('aria-pressed', 'false');
  const box = (await a.locator('elysion-canvas').boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }; // where Enter put the last one
  const before = (await stamps(a)).at(-1)!;

  await a.mouse.move(middle.x, middle.y);
  await a.mouse.down();
  await a.mouse.move(middle.x + 100, middle.y, { steps: 8 });
  await a.mouse.up();
  await expect.poll(async () => (await stamps(b)).at(-1)!.x).toBeGreaterThan(before.x + 60);

  await a.keyboard.press('Delete');
  await expect.poll(() => stamps(b)).toHaveLength(2);
});

test('the toolbar and the menu of the stamps fit a window of 390 px', async () => {
  await a.setViewportSize({ width: 390, height: 700 });
  await a.getByTestId('elysion-stamp-choose').click();

  for (const part of [
    a.getByRole('toolbar', { name: 'Canvas tools' }),
    a.getByRole('menu', { name: 'Choose a stamp' }),
  ]) {
    await expect(part).toBeVisible();
    const { x, width } = (await part.boundingBox())!;
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(390);
  }
});
