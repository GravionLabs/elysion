import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  boardElements,
  chooseTheme,
  createBoard,
  deleteBoardsNamed,
  login,
  openBoard,
  openBoardList,
} from './helpers.js';
import { firstPixel } from './png.js';

/**
 * Emoji keep their colors in the dark theme (#1370), on the screen and in the exports. What the filter of the dark theme does to
 * a picture only a browser shows, and each engine in its own way, so the spec runs in all three. The emoji is the yellow square:
 * one color all over, and the yellow is the color that no counter filter brings back.
 */
test.describe.configure({ mode: 'serial' });

const BOARD = 'E2E dark emoji';

let page: Page;
/** The yellow as the light theme shows it: the emoji font of the system decides which one it is. */
let yellow: string;

const channels = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
const distance = (first: string, second: string) =>
  Math.max(...channels(first).map((value, i) => Math.abs(value - channels(second)[i])));

const EMOJI = {
  type: 'text',
  width: 120,
  height: 150,
  text: '🟨',
  originalText: '🟨',
  fontSize: 120,
  fontFamily: 2,
  lineHeight: 1.25,
  textAlign: 'left',
  verticalAlign: 'top',
};
const BLUE_BOX = {
  type: 'rectangle',
  width: 60,
  height: 60,
  backgroundColor: '#a5d8ff',
  fillStyle: 'solid',
};

/** Puts an element into the middle of the view, above what is there. */
async function add(on: Page, look: object) {
  await on.evaluate(async (given) => {
    const element = { id: 'one', x: 0, y: 0, strokeColor: '#1e1e1e', opacity: 100, ...given };
    const file = JSON.stringify({ type: 'excalidraw', version: 2, elements: [element], files: {} });
    const canvas = document.querySelector('elysion-canvas') as HTMLElement & {
      importFile(file: Blob): Promise<number>;
    };
    await canvas.importFile(new File([file], 'one.excalidraw'));
  }, look);
}

/** The color in the middle of the board as the person sees it. */
async function seenPixel(on: Page): Promise<string> {
  const box = (await on.locator('elysion-canvas canvas.static').boundingBox())!;
  const shot = await on.screenshot({
    clip: {
      x: Math.round(box.x + box.width / 2),
      y: Math.round(box.y + box.height / 2),
      width: 1,
      height: 1,
    },
    scale: 'css',
    animations: 'disabled',
  });
  return firstPixel(shot);
}

/** The color in the middle of an exported picture. */
const exportedPixel = (on: Page, format: 'png' | 'svg', theme: 'light' | 'dark') =>
  on.evaluate(
    async ([kind, look]) => {
      const canvas = document.querySelector('elysion-canvas') as HTMLElement & {
        exportBoard(format: string, options: object): Promise<Blob>;
      };
      const blob = await canvas.exportBoard(kind, { theme: look });
      const image = new Image();
      image.src = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.addEventListener('load', () => resolve(reader.result as string));
        reader.readAsDataURL(blob);
      });
      await image.decode();
      const copy = document.createElement('canvas');
      copy.width = image.naturalWidth;
      copy.height = image.naturalHeight;
      const context = copy.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const middle = [Math.round(copy.width / 2), Math.round(copy.height / 2)] as const;
      const [red, green, blue] = context.getImageData(...middle, 1, 1).data;
      return `#${[red, green, blue].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
    },
    [format, theme] as const,
  );

test.beforeAll(async ({ browser }) => {
  page = await login(browser, USER_A);
  await openBoardList(page);
  const url = await createBoard(page, BOARD);
  await openBoard(page, url);
  await chooseTheme(page, 'Light');
});

test.afterAll(async () => {
  if (page) {
    await openBoardList(page);
    await deleteBoardsNamed(page, BOARD);
  }
  await page?.context().close();
});

test('an emoji has the same color in both themes, and a switch writes nothing', async () => {
  await add(page, EMOJI);
  // A yellow: much red and green, little blue. Anything else is the board or a missing emoji font.
  await expect
    .poll(async () => {
      yellow = await seenPixel(page);
      const [red, green, blue] = channels(yellow);
      return Math.min(red, green) - blue;
    })
    .toBeGreaterThan(80);
  const before = await boardElements(page);

  await chooseTheme(page, 'Dark');
  await expect(page.locator('elysion-canvas')).toHaveAttribute('theme', 'dark');
  await expect(page.locator('.excalidraw.theme--dark').first()).toBeVisible();
  await expect.poll(async () => distance(await seenPixel(page), yellow)).toBeLessThanOrEqual(4);
  expect(await boardElements(page)).toEqual(before);

  await chooseTheme(page, 'Light');
  await expect(page.locator('.excalidraw.theme--dark')).toHaveCount(0);
  await expect.poll(async () => distance(await seenPixel(page), yellow)).toBeLessThanOrEqual(4);
});

for (const format of ['png', 'svg'] as const) {
  test(`a dark ${format} export shows the emoji in its own color`, async () => {
    const light = await exportedPixel(page, format, 'light');
    expect(distance(light, yellow)).toBeLessThanOrEqual(12);
    expect(distance(await exportedPixel(page, format, 'dark'), light)).toBeLessThanOrEqual(4);
  });
}

test('an element above the emoji covers it in the dark theme', async () => {
  await chooseTheme(page, 'Dark');
  await expect.poll(async () => distance(await seenPixel(page), yellow)).toBeLessThanOrEqual(4);
  await add(page, BLUE_BOX);
  // The light blue as the filter of the dark theme shows it.
  await expect.poll(async () => distance(await seenPixel(page), '#154162')).toBeLessThanOrEqual(12);
});
