import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  USER_B,
  boardCard,
  createBoard,
  deleteBoardsNamed,
  elementCount,
  emailOf,
  login,
  openBoard,
  openBoardList,
  glide,
} from './helpers.js';

/**
 * The picture on a board's card (#729): when an editor leaves a board the canvas renders it (480 by 300, light theme) and it is
 * stored; the overview shows it instead of the initials. A viewer never makes one. The picture is fetched with the person's
 * token (an `<img src>` could not send it) and shown from an object URL.
 */
test.describe.configure({ mode: 'serial' });

const BOARD = 'E2E thumbnail';

let a: Page;
let b: Page;
let boardUrl: string;

const isThumbnailPut = (request: { method(): string; url(): string }) =>
  request.method() === 'PUT' && /\/api\/boards\/[^/]+\/thumbnail$/.test(request.url());

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  b = await login(browser, USER_B);
  await openBoardList(a);
  boardUrl = await createBoard(a, BOARD);
  await a.getByRole('button', { name: /^Share/ }).click();
  await a.getByRole('combobox', { name: 'Person' }).fill(emailOf(USER_B));
  await a.getByLabel('Role of the new member').selectOption('Viewer');
  await a.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(a.getByText(emailOf(USER_B))).toBeVisible();
  await a.keyboard.press('Escape');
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

test('an editor who leaves a drawn board makes the picture of its card', async () => {
  const box = (await a.locator('elysion-canvas').boundingBox())!;
  await a.getByTestId('elysion-tool-rectangle').click();
  await a.mouse.move(box.x + 300, box.y + 200);
  await a.mouse.down();
  await glide(a, { x: box.x + 300, y: box.y + 200 }, { x: box.x + 520, y: box.y + 330 }, 6);
  await a.mouse.up();
  await expect.poll(() => elementCount(a)).toBe(1);

  const stored = a.waitForResponse((r) => isThumbnailPut(r.request()));
  // Listened for before the board is left: the list may ask for the picture before the upload has answered this test.
  const path = `/api${new URL(boardUrl).pathname.replace('/board/', '/boards/')}/thumbnail`;
  const shown = a.waitForResponse(
    (r) => r.request().method() === 'GET' && new URL(r.url()).pathname === path && r.ok(),
  );
  await a.getByRole('link', { name: 'Elysion: all boards' }).click();
  expect((await stored).status()).toBe(204);

  // The picture is stored in the background while the list loads: the card of the board just left picks it up when the upload
  // is done (#1016), without a reload of the list.
  await expect(a.getByRole('navigation', { name: 'Rooms' })).toBeVisible();
  const answer = await shown;
  expect(answer.status()).toBe(200);
  expect(answer.headers()['content-type']).toBe('image/png');
  // The board as it looks (a rectangle on its color), not an empty frame: more than a blank 480 by 300 PNG weighs.
  // (`response.body()` of a response the page fetched itself can hang in a long run, so the picture itself is looked at.)
  const picture = boardCard(a, BOARD).locator('app-board-thumbnail img');
  await expect(picture).toBeVisible();
  // Not a blank frame: the pixels of the shown image are not all one color.
  const colors = await picture.evaluate((image: HTMLImageElement) => {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const seen = new Set<number>();
    for (let i = 0; i < pixels.length; i += 4) {
      seen.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
    }
    return seen.size;
  });
  expect(colors).toBeGreaterThan(1);
  const size = await picture.evaluate((image: HTMLImageElement) => ({
    width: image.naturalWidth,
    height: image.naturalHeight,
  }));
  expect(size).toEqual({ width: 480, height: 300 });
});

test('a viewer who leaves the board makes no picture', async () => {
  await openBoard(b, boardUrl);
  const puts: string[] = [];
  b.on('request', (request) => {
    if (isThumbnailPut(request)) puts.push(request.url());
  });

  await b.getByRole('link', { name: 'Elysion: all boards' }).click();
  await expect(boardCard(b, BOARD)).toBeVisible();
  // An upload is asked for while the board is left, before the list loads: once the list has fetched and shown the card's
  // picture, one of this viewer would have been seen.
  await expect(boardCard(b, BOARD).locator('app-board-thumbnail img')).toBeVisible();

  expect(puts).toEqual([]);
});
