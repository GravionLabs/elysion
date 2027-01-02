import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';
import { boardReady, createBoard, openDemo } from './helpers.js';

/** A template on a board with content (#1421): what only a browser can tell, the real canvas and the real focus. */
interface Placed {
  id: string;
  x: number;
  y: number;
  width: number;
}

const elements = (page: Page): Promise<Placed[]> =>
  page.evaluate(async () => {
    const canvas = document.querySelector<
      HTMLElement & { exportBoard?(format: string): Promise<Blob | null> }
    >('elysion-canvas');
    const blob = await canvas?.exportBoard?.('excalidraw');
    return blob ? JSON.parse(await blob.text()).elements : [];
  });

async function chooseTemplate(page: Page) {
  await page.getByRole('button', { name: 'Board', exact: true }).click();
  await page.getByRole('button', { name: /^Templates/ }).click();
  await page
    .getByRole('menu', { name: 'Templates' })
    .getByRole('menuitem', { name: /^Welcome to Elysion/ })
    .click();
}

test('a board with a note: Escape changes nothing, add beside keeps the note', async ({ page }) => {
  await openDemo(page);
  await createBoard(page, 'Template beside');
  await boardReady(page);
  await page.getByTestId('elysion-tool-sticky').click();
  await expect.poll(async () => (await elements(page)).length).toBe(2);
  const note = await elements(page);
  const question = page.getByRole('alertdialog', { name: 'Add a template' });

  await chooseTemplate(page);
  await expect(question.getByRole('button', { name: 'Add beside' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(page.locator('elysion-canvas .excalidraw').first()).toBeFocused();
  expect(await elements(page)).toEqual(note);

  await chooseTemplate(page);
  await question.getByRole('button', { name: 'Add beside' }).click();
  await expect.poll(async () => (await elements(page)).length).toBeGreaterThan(2);
  const after = await elements(page);
  const ids = note.map((element) => element.id);
  expect(after.filter((element) => ids.includes(element.id))).toEqual(note);
  const right = Math.max(...note.map((element) => element.x + element.width));
  for (const added of after.filter((element) => !ids.includes(element.id))) {
    expect(Math.min(added.x, added.x + added.width)).toBeGreaterThan(right);
  }
});
