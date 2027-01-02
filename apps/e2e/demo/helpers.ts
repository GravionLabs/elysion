import { type Page, expect } from '@playwright/test';

/** The board list of the demo, with its first load done. `path` is the route after the hash. */
export async function openDemo(page: Page, path = ''): Promise<void> {
  await page.goto(path ? `./en/#/${path}` : './');
  await expect(page.getByRole('navigation', { name: 'Rooms' })).toBeVisible();
}

export const boardCards = (page: Page, name: string) =>
  page.locator('ul.boards > li').filter({ has: page.getByText(name, { exact: true }) });

/** Waits until the board on the page is connected to the board server inside the page and shows its canvas. */
export async function boardReady(page: Page): Promise<void> {
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await expect(page.getByTestId('elysion-tool-rectangle')).toBeVisible();
}

export async function createBoard(page: Page, name: string): Promise<string> {
  await page.getByRole('button', { name: 'New board', exact: true }).click();
  await page.getByRole('textbox', { name: 'Board name' }).fill(name);
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/#\/board\/[0-9a-f-]+$/);
  await boardReady(page);
  return page.url();
}

/** Draws a rectangle of 80 by 60 px, its corner at this point of the canvas, and leaves the tool. */
export async function drawRectangle(page: Page, x: number, y: number): Promise<void> {
  const canvas = await page.locator('elysion-canvas').boundingBox();
  const box = canvas ?? { x: 0, y: 0 };
  await page.getByTestId('elysion-tool-rectangle').click();
  await page.mouse.move(box.x + x, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + x + 80, box.y + y + 60, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
}

interface Exported {
  elements: { id: string; type: string; fileId?: string | null }[];
  files?: Record<string, { dataURL: string }>;
}

/** The board as its own export has it; nothing while the canvas is not up. */
export async function exported(page: Page): Promise<Exported> {
  return page.evaluate(async () => {
    const canvas = document.querySelector<
      HTMLElement & { exportBoard?(format: string): Promise<Blob | null> }
    >('elysion-canvas');
    const blob = await canvas?.exportBoard?.('excalidraw');
    return blob ? JSON.parse(await blob.text()) : { elements: [] };
  });
}

export const elementCount = async (page: Page) => (await exported(page)).elements.length;

export const userButton = (page: Page) => page.locator('app-user-menu .user-button');
