import { type Page, type Request, type Route, expect, test } from '@playwright/test';
import {
  USER_A,
  USER_B,
  boardElements,
  canUseCompose,
  compose,
  createBoard,
  deleteBoardsNamed,
  elementCount,
  emailOf,
  expectAccessible,
  login,
  openBoard,
  waitForApi,
  openBoardList,
  glide,
  sendFiles,
  sentFile,
} from './helpers.js';
import { makePng } from './png.js';

/**
 * Losing and regaining the connection (#718): the realtime service is stopped while two people are on a board; the
 * top bar no longer says "Connected", the person who draws during the outage keeps what was drawn, and when the service is back
 * the status returns and the other person has everything. A second run with a WS token of 5 seconds shows that a token
 * that has run out neither ends an open connection nor stops a reconnect.
 *
 * It stops a container of the stack the tests run against, so it is skipped where that is not allowed (`E2E_NO_COMPOSE`).
 * (`docker compose stop` and not `pause`: a frozen process keeps its TCP connections open and the browser would not
 * notice anything.)
 */
test.describe.configure({ mode: 'serial' });
test.skip(!canUseCompose, 'E2E_NO_COMPOSE is set: the stack is not ours to stop');

const BOARD = 'E2E reconnect';

let a: Page;
let b: Page;
let boardUrl: string;

async function drawRectangle(page: Page, x: number, y: number) {
  const box = (await page.locator('elysion-canvas').boundingBox())!;
  await page.getByTestId('elysion-tool-rectangle').click();
  await page.mouse.move(box.x + x, box.y + y);
  await page.mouse.down();
  await glide(page, { x: box.x + x, y: box.y + y }, { x: box.x + x + 60, y: box.y + y + 40 }, 5);
  await page.mouse.up();
}

async function bothSee(expected: number) {
  await expect.poll(() => elementCount(a), { timeout: 60_000 }).toBe(expected);
  await expect.poll(() => elementCount(b), { timeout: 60_000 }).toBe(expected);
}

/**
 * Stops the realtime service, lets `during` run while it is down, and starts it again. `whenStarted` is for what has to
 * be looked for from then on: each tab waits its own random delay before its next attempt (up to 30 s, #1101), so one
 * of them can be back long before the other.
 */
async function outage(during: () => Promise<void>, whenStarted?: () => Promise<void>) {
  await compose(['stop', 'realtime']);
  try {
    // "Offline", or "Connecting…" before the first attempt has failed.
    await expect(a.getByText('Connected', { exact: true })).toHaveCount(0, { timeout: 30_000 });
    await expect(a.getByText(/^\s*(Offline|Connecting…)\s*$/)).toBeVisible();
    await during();
  } finally {
    await compose(['start', 'realtime']);
  }
  await whenStarted?.();
  await expect(a.getByText('Connected', { exact: true })).toBeVisible({ timeout: 90_000 });
  await expect(b.getByText('Connected', { exact: true })).toBeVisible({ timeout: 90_000 });
}

/** Lets the 5 second token of a connection run out. */
async function outliveToken(page: Page) {
  // Time itself is under test: the token runs out by the server's clock. Nothing on the page shows it, and Playwright's
  // clock only moves the browser's.
  // oxlint-disable-next-line no-restricted-properties -- time itself is under test (see above)
  await page.waitForTimeout(8_000);
}

/**
 * Whether the store on the device holds the element. A read runs after the writes asked for before it, so what was written
 * before this call is committed when it answers.
 */
const storedOnDevice = (page: Page, id: string) =>
  page.evaluate(async (elementId) => {
    for (const { name } of await indexedDB.databases()) {
      if (!name?.startsWith('elysion-board:')) continue;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        if (!db.objectStoreNames.contains('updates')) continue;
        const updates = await new Promise<Uint8Array[]>((resolve, reject) => {
          const request = db.transaction('updates').objectStore('updates').getAll();
          request.onsuccess = () => resolve(request.result as Uint8Array[]);
          request.onerror = () => reject(request.error);
        });
        if (updates.some((update) => new TextDecoder().decode(update).includes(elementId))) {
          return true;
        }
      } finally {
        db.close();
      }
    }
    return false;
  }, id);

test.beforeAll(async ({ browser }) => {
  // A WS token that lives for 5 seconds (the BFF is the only one that reads it).
  await compose(['up', '-d', '--no-deps', 'bff'], { WS_TOKEN_TTL_SECONDS: '5' });
  await waitForApi();
  a = await login(browser, USER_A);
  b = await login(browser, USER_B);
  await openBoardList(a);
  boardUrl = await createBoard(a, BOARD);
  await a.getByRole('button', { name: /^Share/ }).click();
  await a.getByRole('combobox', { name: 'Person' }).fill(emailOf(USER_B));
  await a.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(a.getByText(emailOf(USER_B))).toBeVisible();
  await a.keyboard.press('Escape');
  await openBoard(b, boardUrl);
});

test.afterAll(async () => {
  await compose(['start', 'realtime']).catch(() => undefined);
  await compose(['up', '-d', '--no-deps', 'bff']).catch(() => undefined); // back to the normal token lifetime
  await waitForApi().catch(() => undefined);
  if (a) {
    await openBoardList(a);
    await deleteBoardsNamed(a, BOARD);
  }
  await a?.context().close();
  await b?.context().close();
});

test('what one person draws during an outage reaches the other when the service is back', async () => {
  await drawRectangle(a, 320, 150);
  await bothSee(1);

  await outage(async () => {
    await expect(b.getByText('Connected', { exact: true })).toHaveCount(0, { timeout: 30_000 });
    await drawRectangle(a, 320, 350);
    await drawRectangle(a, 520, 350);
    expect(await elementCount(a)).toBe(3);
    expect(await elementCount(b)).toBe(1);
  });

  await bothSee(3);
});

test('a token that has run out ends neither an open connection nor a reconnect', async () => {
  // The token of this connection is past its 5 seconds: the connection stays up and keeps carrying changes.
  await outliveToken(a);
  await expect(a.getByText('Connected', { exact: true })).toBeVisible();
  await drawRectangle(a, 720, 150);
  await bothSee(4);

  await outage(async () => {
    await outliveToken(a);
  });

  await bothSee(4);
  await drawRectangle(b, 720, 350);
  await bothSee(5);
  expect((await boardElements(a)).length).toBe(5);
  await expect(a.getByRole('alert')).toHaveCount(0);
});

/** The text of the board's text elements, as the canvas holds them. */
const texts = async (page: Page) =>
  (await boardElements(page)).filter((element) => element.type === 'text').map((e) => e.text);

async function editText(page: Page, x: number, y: number, text: string) {
  const box = (await page.locator('elysion-canvas').boundingBox())!;
  await page.mouse.dblclick(box.x + x, box.y + y);
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

test('both people change the same text during an outage and have the same text when it is back (#735)', async () => {
  const box = (await a.locator('elysion-canvas').boundingBox())!;
  await a.getByTestId('elysion-tool-text').click();
  await a.mouse.click(box.x + 420, box.y + 470);
  await a.keyboard.type('Original');
  await a.keyboard.press('Escape');
  await a.keyboard.press('Escape');
  await bothSee(6);

  await outage(
    async () => {
      await expect(b.getByText('Connected', { exact: true })).toHaveCount(0, { timeout: 30_000 });
      await editText(a, 450, 485, 'Changed by A');
      await editText(b, 450, 485, 'Changed by B');
      expect(await texts(a)).toEqual(['Changed by A']);
      expect(await texts(b)).toEqual(['Changed by B']);

      // After 10 seconds the bar says that the work is kept on the device, with what is waiting to be sent.
      await expect(
        a.getByText(/Working offline\. Your changes are saved on this device/),
      ).toBeVisible({
        timeout: 30_000,
      });
      await expect(a.getByText(/changes? waiting/)).toBeVisible();
      await expectAccessible(a, 'the offline bar');
    },
    () => expect(a.getByText(/^\s*Back online/)).toBeVisible({ timeout: 90_000 }),
  );
  let seen = '';
  await expect
    .poll(
      async () => {
        const [mine, theirs] = [await texts(a), await texts(b)];
        seen = JSON.stringify({ a: mine, b: theirs });
        return (
          mine.length === 1 && mine[0] === theirs[0] && /^Changed by [AB]$/.test(mine[0] ?? '')
        );
      },
      { timeout: 60_000 },
    )
    .toBe(true)
    .catch((error: Error) => {
      throw new Error(`${error.message}\nthe texts at the end: ${seen}`);
    });
});

test('a tab that is reloaded during an outage keeps what was drawn, and sends it when the service is back (#735)', async () => {
  await outage(async () => {
    const before = new Set((await boardElements(a)).map((element) => element.id));
    await drawRectangle(a, 620, 450);
    expect(await elementCount(a)).toBe(7);
    const drawn = (await boardElements(a)).find((element) => !before.has(element.id))!;
    await expect.poll(() => storedOnDevice(a, drawn.id)).toBe(true); // the change is written to the device
    await a.reload(); // the service is still down: the page comes up without the board
  });

  await bothSee(7);
  // Nothing of it is left on the device once it was sent.
  await expect
    .poll(
      () =>
        a.evaluate(async () => {
          const names = ((await indexedDB.databases?.()) ?? []).map((d) => d.name ?? '');
          return names.filter((name) => name.startsWith('elysion-board:')).length;
        }),
      { timeout: 30_000 },
    )
    .toBe(0);
});

/** The `fileId` of the board's image elements, as the canvas holds them. */
const imageIds = async (page: Page) =>
  (await boardElements(page))
    .filter((element) => element.type === 'image')
    .map((element) => element.fileId);

/** The ids of the files whose bytes the canvas has: what its own export holds. */
const fileIds = (page: Page) =>
  page.evaluate(async () => {
    const canvas = document.querySelector('elysion-canvas') as HTMLElement & {
      exportBoard(format: string): Promise<Blob | null>;
    };
    const blob = await canvas.exportBoard('excalidraw');
    if (!blob) return [];
    return Object.keys((JSON.parse(await blob.text()) as { files?: object }).files ?? {});
  });

// The uploads go to the BFF, which stays up: they are failed in the browser until the service is back.
const uploads = '**/api/boards/*/files/*';
const isUpload = (request: Request) =>
  request.method() === 'PUT' && request.url().includes('/files/');
const failUploads = (route: Route) =>
  isUpload(route.request()) ? route.abort('internetdisconnected') : route.fallback();

test('an image inserted during an outage stays and reaches the other person when the service is back (#1078)', async () => {
  await outage(async () => {
    await a.route(uploads, failUploads);
    const failed = a.waitForEvent('requestfailed', isUpload);
    await sendFiles(a, 'drop', [sentFile('offline.png', 'image/png', makePng(96, 64))], {
      x: 820,
      y: 450,
    });
    await failed;
    expect(await imageIds(a)).toHaveLength(1);
    await expect(a.getByText(/not stored yet/)).toHaveCount(0);
  });

  const stored = a.waitForResponse((response) => isUpload(response.request()), { timeout: 60_000 });
  await a.unroute(uploads, failUploads);
  expect((await stored).ok()).toBe(true);

  const [fileId] = await imageIds(a);
  await expect.poll(() => imageIds(b), { timeout: 60_000 }).toEqual([fileId]);
  // The other person has the file too, not only the element.
  await expect.poll(() => fileIds(b), { timeout: 60_000 }).toContain(fileId);
});

/** The ids of the images whose bytes the device keeps until they are uploaded. */
const imagesOnDevice = (page: Page) =>
  page.evaluate(async () => {
    const name = 'elysion-waiting-images';
    if (!(await indexedDB.databases()).some((database) => database.name === name)) return [];
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
        const request = db.transaction('images').objectStore('images').getAllKeys();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return keys.map((key) => (key as string[])[1]);
    } finally {
      db.close();
    }
  });

test('an image that waits for its upload survives a reload during an outage and is uploaded afterwards (#1151)', async () => {
  const before = await imageIds(a);
  let fileId = '';

  await outage(async () => {
    await a.route(uploads, failUploads);
    const failed = a.waitForEvent('requestfailed', isUpload);
    await sendFiles(a, 'drop', [sentFile('reload.png', 'image/png', makePng(80, 60))], {
      x: 820,
      y: 250,
    });
    await failed;
    fileId = (await imageIds(a)).find((id) => !before.includes(id))!;
    // Both are written to the device: the element with its reference, and the bytes.
    await expect.poll(() => storedOnDevice(a, fileId)).toBe(true);
    await expect.poll(() => imagesOnDevice(a)).toEqual([fileId]);
    await a.reload(); // the service is still down: the page comes up without the board
  });

  // The author sees the image again, from the device: nobody has the file yet.
  await expect.poll(() => fileIds(a), { timeout: 60_000 }).toContain(fileId);
  expect(await fileIds(b)).not.toContain(fileId);

  await a.unroute(uploads, failUploads);
  await expect.poll(() => fileIds(b), { timeout: 60_000 }).toContain(fileId);
  await expect.poll(() => imagesOnDevice(a), { timeout: 30_000 }).toEqual([]);
});
