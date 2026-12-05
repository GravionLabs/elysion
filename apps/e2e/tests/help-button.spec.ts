import { type Page, expect, test } from '@playwright/test';
import { USER_A, createBoard, deleteBoard, login, openBoard } from './helpers.js';

/**
 * The help button is part of the canvas toolbar (#989): after the zoom buttons, opening Excalidraw's help dialog. Excalidraw's
 * own floating help button is hidden, so no `.help-icon` sits on the minimap.
 */
const BOARD_NAME = 'E2E help button';

let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await login(browser, USER_A);
  await page.goto('/');
  await createBoard(page, BOARD_NAME);
});

test.afterAll(async () => {
  if (page) {
    await page.goto('/');
    await deleteBoard(page, BOARD_NAME);
  }
});

test('the toolbar help button opens the help dialog, and Excalidraw has no floating help button', async () => {
  await openBoard(page, page.url());

  const help = page.getByTestId('elysion-help');
  await expect(help).toBeVisible();
  await expect(help).toHaveAttribute('title', 'Help (?)');
  await help.click();

  await expect(page.locator('.HelpDialog')).toBeVisible();
  // Excalidraw still renders its button; it is hidden by CSS, so none is visible.
  await expect(page.locator('.help-icon:visible')).toHaveCount(0);
  await expect(page.locator('.elysion-minimap .help-icon')).toHaveCount(0);
});
