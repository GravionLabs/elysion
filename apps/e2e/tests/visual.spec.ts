import { type Locator, type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  createBoard,
  deleteBoardsNamed,
  login,
  openBoardList,
  openBoardMenu,
} from './helpers.js';

/**
 * Visual regression (#969): screenshot comparisons of the board list (empty and filled), the New board dialog, a board with the
 * top bar and its menus, and the share dialog, in the light and the dark theme. The baselines are in `visual.spec.ts-snapshots/`;
 * update them with `pnpm test:visual:update` and look at the changed images in review.
 *
 * Fixed data: a room of its own (so the list holds only what this test makes), boards with fixed names, an empty canvas (the
 * canvas drawings are not compared pixel by pixel). Animations are switched off (`animations: 'disabled'`, reduced motion) and
 * what depends on the time (the dates of the cards, the thumbnails) is masked.
 */
test.describe.configure({ mode: 'serial' });

const ROOM = 'E2E visual room';
const BOARD_A = 'E2E visual board';
const BOARD_B = 'E2E visual second board';
const THEMES = ['light', 'dark'] as const;

let a: Page;

/** What changes from run to run on the board list: the dates and the thumbnails. */
const volatile = (page: Page): Locator[] => [
  page.locator('.board-date'),
  page.locator('app-board-thumbnail'),
];

async function setTheme(page: Page, theme: (typeof THEMES)[number]): Promise<void> {
  await page.evaluate((value) => localStorage.setItem('elysion.theme', value), theme);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

const shot = (page: Page, name: string, mask: Locator[] = []) =>
  expect(page).toHaveScreenshot(`${name}.png`, {
    animations: 'disabled',
    caret: 'hide',
    mask,
    maxDiffPixelRatio: 0.002,
  });

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  await a.emulateMedia({ reducedMotion: 'reduce' });
  await openBoardList(a);
  await a.getByRole('button', { name: '+ New room' }).click();
  await a.getByRole('textbox', { name: 'Room name' }).fill(ROOM);
  await a.getByRole('button', { name: 'Create', exact: true }).click();
  await a
    .getByRole('navigation', { name: 'Rooms' })
    .getByRole('link', { name: new RegExp(ROOM) })
    .click();
});

test.afterAll(async () => {
  if (a) {
    await a.evaluate(() => localStorage.setItem('elysion.theme', 'light'));
    await openBoardList(a);
    const room = a.getByRole('navigation', { name: 'Rooms' }).getByRole('link', { name: ROOM });
    if (await room.count()) {
      await room.click();
      await deleteBoardsNamed(a, BOARD_A);
      await deleteBoardsNamed(a, BOARD_B);
      await a.getByRole('button', { name: 'Delete room' }).click();
      await a.getByRole('alertdialog').getByRole('button', { name: 'Delete room' }).click();
    }
  }
  await a?.context().close();
});

for (const theme of THEMES) {
  test(`the board list and the New board dialog, ${theme}`, async () => {
    await openBoardList(a);
    await a
      .getByRole('navigation', { name: 'Rooms' })
      .getByRole('link', { name: new RegExp(ROOM) })
      .click();
    await setTheme(a, theme);
    // The room is the one that was open last, so the list opens on it again.
    await expect(a.getByRole('button', { name: 'Delete room' })).toBeVisible();
    await expect(a.getByText(BOARD_A, { exact: true })).toHaveCount(0);
    await expect(a.getByRole('main')).toHaveScreenshot(`board-list-empty-${theme}.png`, {
      animations: 'disabled',
      caret: 'hide',
      maxDiffPixelRatio: 0.002,
    });

    await a
      .getByRole('button', { name: /New board/ })
      .first()
      .click();
    await a.getByRole('textbox', { name: 'Board name' }).fill(BOARD_A);
    await expect(a.getByRole('dialog')).toBeVisible();
    await a.waitForTimeout(500); // the template previews draw
    await shot(a, `new-board-dialog-${theme}`);
    await a.getByRole('button', { name: 'Create' }).click();
    await expect(a).toHaveURL(/\/board\/[0-9a-f-]+$/);
    await expect(a.getByText('Connected', { exact: true })).toBeVisible();
    await a.waitForTimeout(1500);

    // The board page: the top bar and the menus; the board is empty, canvas drawings are not compared.
    await shot(a, `board-${theme}`);
    await openBoardMenu(a);
    await shot(a, `board-menu-${theme}`);
    await a.keyboard.press('Escape');
    await a.getByRole('button', { name: /^Share/ }).click();
    await expect(a.getByRole('dialog')).toBeVisible();
    await a.waitForTimeout(500);
    await shot(a, `share-dialog-${theme}`);
    await a.keyboard.press('Escape');

    // The filled list: two boards in the room; the dates and the thumbnails are masked.
    await openBoardList(a);
    await a
      .getByRole('navigation', { name: 'Rooms' })
      .getByRole('link', { name: new RegExp(ROOM) })
      .click();
    await expect(a.getByText(BOARD_A, { exact: true }).first()).toBeVisible();
    if ((await a.getByText(BOARD_B, { exact: true }).count()) === 0) {
      await createBoard(a, BOARD_B);
      await openBoardList(a);
      await a
        .getByRole('navigation', { name: 'Rooms' })
        .getByRole('link', { name: new RegExp(ROOM) })
        .click();
    }
    await expect(a.getByText(BOARD_B, { exact: true }).first()).toBeVisible();
    await expect(a.getByRole('main')).toHaveScreenshot(`board-list-filled-${theme}.png`, {
      animations: 'disabled',
      caret: 'hide',
      mask: volatile(a),
      maxDiffPixelRatio: 0.002,
    });

    // Leave the room empty for the next theme.
    await deleteBoardsNamed(a, BOARD_A);
    await deleteBoardsNamed(a, BOARD_B);
  });
}
