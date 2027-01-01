import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  USER_B,
  boardElements,
  createBoard,
  deleteBoardsNamed,
  elementCount,
  emailOf,
  glide,
  login,
  openBoard,
  openBoardList,
  pan,
} from './helpers.js';

/**
 * What a person does first on a board, as the canvas tells the shell (`useraction`, #1310): each action is done with the mouse in
 * the real Excalidraw, and the other person's page tells nothing. The tests run in order on one board.
 */
test.describe.configure({ mode: 'serial' });

const BOARD = 'E2E user action';

let a: Page;
let b: Page;

interface Recorder {
  userActions?: string[];
}
type Point = { x: number; y: number };

const record = (page: Page) =>
  page.evaluate(() => {
    const kinds: string[] = ((window as Recorder).userActions = []);
    document.addEventListener('useraction', (event) =>
      kinds.push((event as CustomEvent<{ kind: string }>).detail.kind),
    );
  });
/** What the page told since the last call. */
const told = (page: Page) =>
  page.evaluate(() => (window as Recorder).userActions?.splice(0) ?? ['not recorded']);

/**
 * The page tells exactly these. Zooming in and out again comes after them: a new action ends the one before, so whatever was
 * still to be told is told before the two `view-moved` of the zoom buttons. The view is the same afterwards.
 */
async function expectTold(page: Page, kinds: string[]): Promise<void> {
  const all: string[] = [];
  const count = async () => all.push(...(await told(page)));
  await expect.poll(count).toBeGreaterThanOrEqual(kinds.length);
  await page.getByTestId('elysion-zoom-in').click();
  await expect.poll(count).toBeGreaterThan(kinds.length);
  await page.getByTestId('elysion-zoom-out').click();
  await expect.poll(count).toBeGreaterThan(kinds.length + 1);
  expect(all).toEqual([...kinds, 'view-moved', 'view-moved']);
}

const middle = async (page: Page): Promise<Point> => {
  const box = (await page.locator('elysion-canvas').boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

async function drag(page: Page, from: Point, to: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await glide(page, from, to);
  await page.mouse.up();
}

const arrows = async (page: Page) =>
  (await boardElements(page)).filter((element) => element.type === 'arrow').length;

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
  await record(a);
  await record(b);
});

test.afterAll(async () => {
  if (a) {
    await openBoardList(a);
    await deleteBoardsNamed(a, BOARD);
  }
  await a?.context().close();
  await b?.context().close();
});

test('a note is added, moved and written on, each told once', async () => {
  const center = await middle(a);
  await a.getByTestId('elysion-tool-sticky').click();
  await expectTold(a, ['note-added']);

  const grip = { x: center.x - 60, y: center.y - 50 };
  await drag(a, grip, { x: grip.x - 260, y: grip.y });
  await expectTold(a, ['element-moved']);

  await a.mouse.dblclick(center.x - 260, center.y);
  await a.keyboard.type('Pairing');
  await a.mouse.click(center.x, center.y - 250);
  await expectTold(a, ['text-edited']);
});

test('a connector dragged from a connection point connects, to an empty place with a new note', async () => {
  const center = await middle(a);
  await a.mouse.move(center.x - 320, center.y - 50);
  const right = a.locator('[data-connection-point$=":right"]');
  await expect(right).toHaveCount(1);
  const box = (await right.boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await drag(a, from, { x: center.x + 200, y: center.y });
  await expect.poll(() => arrows(a)).toBe(1);
  await expectTold(a, ['note-added', 'connected']);
  await a.keyboard.press('Escape'); // the text of the new note is open and stays as it is

  // The Connector tool of Excalidraw, from the second note to the first.
  await a.mouse.click(center.x, center.y - 250);
  await a.getByTestId('elysion-tool-arrow').click();
  await drag(a, { x: center.x + 180, y: center.y + 50 }, { x: center.x - 240, y: center.y + 50 });
  await expect.poll(() => arrows(a)).toBe(2);
  await expectTold(a, ['connected']);
});

test('the wheel, a zoom button and the minimap move the view, undo and redo tell nothing', async () => {
  await pan(a, 130);
  await expectTold(a, ['view-moved']);
  await a.getByTestId('elysion-zoom-in').click();
  await expectTold(a, ['view-moved']);
  await a.getByTestId('elysion-zoom-fit').click();
  await expectTold(a, ['view-moved']);
  const map = (await a.locator('.elysion-minimap canvas').boundingBox())!;
  await a.mouse.click(map.x + 20, map.y + 20);
  await expectTold(a, ['view-moved']);

  const before = await elementCount(a);
  await a.getByTestId('elysion-undo').click();
  await expect.poll(() => elementCount(a)).toBe(before - 1);
  await a.getByTestId('elysion-redo').click();
  await expect.poll(() => elementCount(a)).toBe(before);
  await expectTold(a, []);
});

test('the other person got all of it and their page told nothing', async () => {
  await expect.poll(() => arrows(b)).toBe(2);
  await expectTold(b, []);
});

test('the canvas answers where its controls are, and null for one that is not shown', async () => {
  const rect = (name: string) =>
    a.evaluate((control) => {
      const canvas = document.querySelector<
        HTMLElement & { controlRect(name: string): DOMRect | null }
      >('elysion-canvas')!;
      const box = canvas.controlRect(control);
      return box && { x: box.x, y: box.y, width: box.width, height: box.height };
    }, name);

  for (const [name, testId] of [
    ['sticky', 'elysion-tool-sticky'],
    ['comments', 'elysion-tool-comments'],
    ['help', 'elysion-help'],
  ])
    expect(await rect(name)).toEqual(await a.getByTestId(testId).boundingBox());
  const zoom = (await rect('zoom'))!;
  const fit = (await a.getByTestId('elysion-zoom-fit').boundingBox())!;
  expect(zoom.x).toBe((await a.getByTestId('elysion-zoom-out').boundingBox())!.x);
  expect(zoom.x + zoom.width).toBe(fit.x + fit.width);

  await a.keyboard.press('Escape');
  const center = await middle(a);
  await a.mouse.click(center.x, center.y - 300);
  await expect(a.getByTestId('elysion-connect')).toHaveCount(0);
  expect(await rect('connect')).toBeNull();
});

test('a drag on a board with 3,000 elements is told once, the import before it not at all', async () => {
  const center = await middle(a);
  await a.evaluate(async () => {
    const elements = Array.from({ length: 3000 }, (_, i) => ({
      type: 'rectangle',
      id: `many-${i}`,
      x: (i % 60) * 40,
      y: Math.floor(i / 60) * 40,
      width: 30,
      height: 30,
      backgroundColor: '#ffc9c9',
      fillStyle: 'solid',
    }));
    const canvas = document.querySelector<
      HTMLElement & { importFile(file: Blob): Promise<number> }
    >('elysion-canvas')!;
    await canvas.importFile(new Blob([JSON.stringify({ type: 'excalidraw', elements })]));
  });
  await expect.poll(() => elementCount(a), { timeout: 30_000 }).toBe(3000);
  await expectTold(a, []); // an import is no action of the person

  await a.mouse.click(center.x, center.y); // the canvas has the focus
  await a.keyboard.press('Control+a');
  await told(a);
  await drag(a, center, { x: center.x + 80, y: center.y + 40 });
  await expectTold(a, ['element-moved']);
});
