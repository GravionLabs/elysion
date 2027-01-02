import { makePng } from '../tests/png.js';
import { expect, test } from './fixtures.js';
import {
  boardCards,
  boardReady,
  createBoard,
  drawRectangle,
  elementCount,
  exported,
  openDemo,
} from './helpers.js';

const EXAMPLES = [
  'Welcome to Elysion',
  'Sailboat retrospective',
  'Sprint planning',
  'Story mapping',
];

test('the first visit shows the example boards and room, also after a reload', async ({ page }) => {
  await openDemo(page);
  await expect(page).toHaveURL(/\/elysion\/demo\/en\/#\/$/);
  for (const round of ['first visit', 'reload']) {
    if (round === 'reload') await page.reload();
    for (const name of EXAMPLES) await expect(boardCards(page, name), round).toHaveCount(1);
    await expect(page.getByRole('link', { name: /^Team Phoenix 2$/ })).toBeVisible();
  }
});

test('a new board keeps what is drawn on it over a reload', async ({ page }) => {
  await openDemo(page);
  await createBoard(page, 'Demo drawing');
  await drawRectangle(page, 400, 250);
  await expect.poll(() => elementCount(page)).toBe(1);

  await page.reload();
  await boardReady(page);
  await expect.poll(() => elementCount(page)).toBe(1);

  await openDemo(page);
  await boardCards(page, 'Demo drawing').getByRole('link').click();
  await boardReady(page);
  await expect.poll(() => elementCount(page)).toBe(1);
});

test('two tabs with the same board show each other what is drawn', async ({ page, context }) => {
  await openDemo(page);
  const url = await createBoard(page, 'Demo two tabs');
  const other = await context.newPage();
  await other.goto(url);
  await boardReady(other);

  await drawRectangle(page, 400, 250);
  await expect.poll(() => elementCount(other)).toBe(1);
  await drawRectangle(other, 600, 250);
  await expect.poll(() => elementCount(page)).toBe(2);
});

test('an image survives a reload', async ({ page }) => {
  await openDemo(page);
  await createBoard(page, 'Demo image');
  const base64 = makePng(96, 64).toString('base64');
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    transfer.items.add(new File([bytes], 'demo.png', { type: 'image/png' }));
    const target = document.elementFromPoint(640, 400)!;
    target.dispatchEvent(
      new DragEvent('drop', {
        dataTransfer: transfer,
        clientX: 640,
        clientY: 400,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, base64);
  const stored = async () => {
    const { elements, files } = await exported(page);
    const image = elements.find((element) => element.type === 'image');
    return image?.fileId ? files?.[image.fileId]?.dataURL : undefined;
  };
  await expect.poll(stored).toContain('data:image/png');
  // The card of the board has its picture once the board was left, which comes after the upload of the image.
  await page.getByRole('link', { name: 'All boards', exact: true }).click();
  await expect(boardCards(page, 'Demo image').locator('img')).toBeVisible();

  await page.reload();
  await boardCards(page, 'Demo image').getByRole('link').click();
  await boardReady(page);
  await expect.poll(stored).toContain('data:image/png');
});

test('a board moved into a new room is in it after a reload', async ({ page }) => {
  await openDemo(page);
  await page.getByRole('button', { name: '+ New room' }).click();
  await page.getByRole('textbox', { name: 'Room name' }).fill('Demo room');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Demo room' })).toBeVisible();
  await page.getByRole('link', { name: /^All boards \d+$/ }).click();

  const card = boardCards(page, 'Story mapping');
  await card.hover();
  await card.getByRole('button', { name: /Move .*Story mapping/ }).click();
  await page.getByRole('menuitem', { name: 'Demo room' }).click();
  await expect(page.getByRole('link', { name: /^Demo room 1$/ })).toBeVisible();

  await page.reload();
  await page.getByRole('link', { name: /^Demo room 1$/ }).click();
  await expect(boardCards(page, 'Story mapping')).toHaveCount(1);
});

test('a voting goes from its start to the result', async ({ page }) => {
  await openDemo(page);
  await createBoard(page, 'Demo voting');
  await drawRectangle(page, 400, 250);
  await expect.poll(() => elementCount(page)).toBe(1);

  await page.getByRole('button', { name: /^Voting/ }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const frame = page.locator('[data-voting-frame]');
  await expect(frame).toHaveCount(1);
  const box = (await frame.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('button', { name: /^Voting/ })).toContainText('left');

  await page.getByRole('button', { name: /^Voting/ }).click();
  await page.getByRole('button', { name: 'End voting' }).click();
  const results = page.getByRole('dialog', { name: /^Results/ });
  await expect(results).toContainText('1 vote in total.');
});

test('a saved version is restored', async ({ page }) => {
  await openDemo(page);
  await createBoard(page, 'Demo versions');
  await drawRectangle(page, 400, 250);
  await expect.poll(() => elementCount(page)).toBe(1);

  const history = page.getByRole('complementary', { name: 'History' });
  await page.keyboard.press('Alt+h');
  await history.getByRole('button', { name: 'Save version' }).click();
  await history.getByRole('textbox', { name: 'Version name (optional)' }).fill('Good state');
  await page.keyboard.press('Enter');
  await expect(history.getByText('Good state')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(history).toHaveCount(0);

  await drawRectangle(page, 600, 250);
  await expect.poll(() => elementCount(page)).toBe(2);
  await page.keyboard.press('Alt+h');
  await history.getByRole('button', { name: 'Restore Good state' }).click();
  await history.getByRole('button', { name: 'Restore version' }).click();
  await expect(history.getByText(/The version is restored\./)).toBeVisible();
  await expect.poll(() => elementCount(page)).toBe(1);
});

test('"Reset demo" brings back the first visit', async ({ page }) => {
  await openDemo(page);
  await createBoard(page, 'Demo to be reset');
  await drawRectangle(page, 400, 250);
  await page.getByRole('link', { name: 'All boards', exact: true }).click();
  await expect(boardCards(page, 'Demo to be reset')).toHaveCount(1);

  await page.getByRole('button', { name: 'Reset demo' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset demo' }).click();

  await expect(boardCards(page, 'Demo to be reset')).toHaveCount(0);
  for (const name of EXAMPLES) await expect(boardCards(page, name)).toHaveCount(1);
});
