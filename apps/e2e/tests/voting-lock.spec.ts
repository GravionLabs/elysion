import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  USER_B,
  boardElements,
  createBoard,
  deleteBoardsNamed,
  drawRectangle,
  elementCount,
  emailOf,
  login,
  openBoard,
  openBoardList,
} from './helpers.js';

/**
 * An open voting locks the board (#1306): two editors with the real Excalidraw. A drag and the Delete key change nothing for
 * either of them while it is open, the person who started it included, and work again after it.
 */
test.describe.configure({ mode: 'serial' });

const BOARD = 'E2E voting lock';

let a: Page;
let b: Page;
let boardUrl: string;

/** The note's card: where it is on the board. */
const place = async (page: Page) => {
  const card = (await boardElements(page)).find((element) => element.type === 'rectangle');
  return card && { x: Math.round(card.x), y: Math.round(card.y) };
};

/** Where the note is in the window: it is made in the middle of the view. */
const middle = async (page: Page) => {
  const box = (await page.locator('elysion-canvas').boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 + 50 }; // below its text
};

/** Drags from the note by this much, and back if asked (a drag on a locked board pans the view). */
async function dragNote(page: Page, by: number, back = false): Promise<void> {
  const from = await middle(page);
  const to = { x: from.x + by, y: from.y };
  for (const [start, end] of back
    ? [
        [from, to],
        [to, from],
      ]
    : [[from, to]]) {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 8 });
    await page.mouse.up();
  }
}

const rectangleTool = (page: Page) => page.getByTestId('elysion-tool-rectangle');

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  b = await login(browser, USER_B);
  await openBoardList(a);
  boardUrl = await createBoard(a, BOARD);
  await a.getByRole('button', { name: /^Share/ }).click();
  await a.getByRole('combobox', { name: 'Person' }).fill(emailOf(USER_B));
  await a.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(a.getByText(emailOf(USER_B))).toBeVisible();
  await a.keyboard.press('Escape');
  await a.getByTestId('elysion-tool-sticky').click();
  await expect.poll(() => elementCount(a)).toBe(2); // the card and its text
  await openBoard(a, boardUrl);
  await openBoard(b, boardUrl);
  await expect.poll(() => elementCount(b)).toBe(2);
});

test.afterAll(async () => {
  if (a) {
    await openBoardList(a);
    await deleteBoardsNamed(a, BOARD);
  }
  await a?.context().close();
  await b?.context().close();
});

test('a drag and Delete change nothing for both editors while a voting is open', async () => {
  const before = await place(a);
  // B has the note selected when the voting starts.
  const note = await middle(b);
  await b.mouse.click(note.x, note.y);
  await expect(b.getByRole('toolbar', { name: 'Note options' })).toBeVisible();

  await a.getByRole('button', { name: /^Voting/ }).click();
  await a.getByRole('textbox', { name: 'Votes per person' }).fill('3');
  await a.getByRole('button', { name: 'Start', exact: true }).click();

  for (const page of [a, b]) {
    await expect(rectangleTool(page)).toBeDisabled();
    await expect(rectangleTool(page)).toHaveAttribute('title', /^Rectangle \(R\): The voting “/);
    await expect(page.getByRole('toolbar', { name: 'Note options' })).toHaveCount(0);
    // Vote first: a drag on a locked board pans the view, and the way back may end elsewhere (WebKit).
    // A click votes, and selects nothing that Delete could take away.
    const { x, y } = await middle(page);
    await page.mouse.click(x, y);
    await expect(page.getByRole('button', { name: /^Voting/ })).toContainText('2 left');
    await dragNote(page, 120, true);
    await page.keyboard.press('Delete');
    await page.keyboard.press('n');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Control+z');
  }

  // Each page reads its own scene, which a change of its own would have reached at once.
  for (const page of [a, b]) {
    expect(await elementCount(page)).toBe(2);
    expect(await place(page)).toEqual(before);
  }
});

test('the lock is there after a reload', async () => {
  await openBoard(b, boardUrl);

  await expect(rectangleTool(b)).toBeDisabled();
});

test('both can move and delete again once the voting is over', async () => {
  const before = await place(a);
  await a.getByRole('button', { name: /^Voting/ }).click();
  await a.getByRole('button', { name: 'End voting' }).click();
  for (const page of [a, b]) await expect(rectangleTool(page)).toBeEnabled();

  await dragNote(b, -120);
  await expect.poll(async () => (await place(a))?.x).toBeLessThan(before!.x - 60);

  await drawRectangle(a, 750, 450);
  await expect.poll(() => elementCount(b)).toBe(3);
  await a.keyboard.press('Delete'); // what was drawn is selected
  await expect.poll(() => elementCount(b)).toBe(2);
});
