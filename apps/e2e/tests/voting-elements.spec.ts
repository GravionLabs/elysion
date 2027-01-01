import { type Locator, type Page, expect, test } from '@playwright/test';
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
 * A voting on chosen elements (#1309): A selects two of three shapes and starts, B sees both frames and can vote on these
 * only. The frames are there after a reload and go when the voting ends.
 */
test.describe.configure({ mode: 'serial' });

const BOARD = 'E2E voting elements';

let a: Page;
let b: Page;
let boardUrl: string;

const frames = (page: Page) => page.locator('[data-voting-frame]');
const votingButton = (page: Page) => page.getByRole('button', { name: /^Voting/ });
/** The shape furthest to the right, and a point on its left border: a board opens at 100 % with its content in the middle. */
const rightShape = async (page: Page) => {
  const shapes = (await boardElements(page)).sort((one, other) => one.x - other.x);
  const right = shapes[shapes.length - 1];
  const box = (await page.locator('elysion-canvas').boundingBox())!;
  const middle = (shapes[0].x + right.x + right.width) / 2;
  return {
    id: right.id,
    x: box.x + box.width / 2 + right.x - middle,
    y: box.y + box.height / 2,
  };
};
const center = async (element: Locator) => {
  const box = (await element.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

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
  for (const x of [500, 700, 900]) await drawRectangle(a, x, 450);
  await expect.poll(() => elementCount(a)).toBe(3);
  await openBoard(a, boardUrl);
  await openBoard(b, boardUrl);
  await expect.poll(() => elementCount(b)).toBe(3);
});

test.afterAll(async () => {
  if (a) {
    await openBoardList(a);
    await deleteBoardsNamed(a, BOARD);
  }
  await a?.context().close();
  await b?.context().close();
});

test('the form follows the selection on the board, and both see the frames', async () => {
  await votingButton(a).click();
  const scope = a.locator('app-voting-menu').getByRole('status');
  await expect(scope).toHaveText('Everything on the board');

  // Everything, then the right one out of the selection again: the form stays open.
  await a.locator('elysion-canvas').click({ position: { x: 700, y: 600 } });
  await a.keyboard.press('Control+a');
  await expect(scope).toHaveText('3 selected elements');
  const right = await rightShape(a);
  await a.keyboard.down('Shift');
  await a.mouse.click(right.x, right.y);
  await a.keyboard.up('Shift');
  await expect(scope).toHaveText('2 selected elements');

  await a.getByRole('textbox', { name: 'Votes per person' }).fill('3');
  await a.getByRole('button', { name: 'Start', exact: true }).click();

  for (const page of [a, b]) {
    await expect(frames(page)).toHaveCount(2);
    await expect(page.locator(`[data-voting-frame="${right.id}"]`)).toHaveCount(0);
    const hint = page.getByText('click a framed element to vote');
    await expect(hint).toBeVisible();
    // Above the toolbar, which has two rows in this window, not behind it.
    const box = (await hint.boundingBox())!;
    const toolbar = (await page.getByRole('toolbar', { name: 'Canvas tools' }).boundingBox())!;
    expect(box.y + box.height).toBeLessThan(toolbar.y);
  }
});

test('a click votes only on a framed element', async () => {
  const requests: string[] = [];
  b.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/votes'))
      requests.push(request.postData() ?? '');
  });
  const outside = await rightShape(b);
  await b.mouse.click(outside.x, outside.y);

  const framed = frames(b).first();
  const inside = await center(framed);
  await b.mouse.click(inside.x, inside.y);

  // The vote that counts came after the click that does not.
  await expect(votingButton(b)).toContainText('2 left');
  expect(requests).toEqual([
    JSON.stringify({ elementId: await framed.getAttribute('data-voting-frame') }),
  ]);
});

test('the frames are there after a reload and go when the voting ends', async () => {
  await openBoard(b, boardUrl);
  await expect(frames(b)).toHaveCount(2);

  await votingButton(a).click();
  await a.getByRole('button', { name: 'End voting' }).click();

  for (const page of [a, b]) {
    await expect(page.getByRole('dialog', { name: /^Results/ })).toBeVisible();
    await expect(frames(page)).toHaveCount(0);
    expect(await elementCount(page)).toBe(3);
  }
});
