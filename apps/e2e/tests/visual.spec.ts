import { type Locator, type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  canvasSynced,
  createBoard,
  deleteBoardsNamed,
  emailOf,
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
 * what changes per board (the dates of the cards, the previews) is masked. What depends on the other specs of the run or
 * on the stack is fixed or masked too: the counts of the sidebar and the avatar color (derived from the Keycloak user id) are
 * masked, the hint about the sample board (#960) is dismissed, and the person keeps at least one board outside the room (the
 * sample board, or one this spec makes), so the empty room shows "No boards in this room yet", not the first-run "No boards yet".
 */
test.describe.configure({ mode: 'serial' });
// The baselines are Chromium's; Firefox and WebKit render text differently (#968).
test.skip(({ browserName }) => browserName !== 'chromium', 'baselines are Chromium only');

const ROOM = 'E2E visual room';
const BOARD_A = 'E2E visual board';
const BOARD_B = 'E2E visual second board';
const BOARD_OUTSIDE = 'E2E visual board outside the room';
const THEMES = ['light', 'dark'] as const;

let a: Page;

/**
 * What changes from run to run on every screen: the counts of the sidebar (the other specs' boards) and the color of the
 * person's avatar (derived from the Keycloak user id, which is new on every fresh stack).
 */
const counts = (page: Page): Locator[] => [
  page.getByRole('navigation', { name: 'Rooms' }).locator('.entry-count'),
  page.locator('.user-avatar, .presence .avatar'),
];

/** ... and on a filled list also the dates and the previews (the thumbnail, or a tint derived from the board id). */
const volatile = (page: Page): Locator[] => [
  ...counts(page),
  page.locator('.board-date'),
  page.locator('.board-preview'),
];

/** The board list has loaded: it shows its search, or the first-run empty list. */
async function listReady(page: Page): Promise<void> {
  await expect(
    page
      .getByRole('searchbox', { name: 'Search boards' })
      .or(page.getByRole('heading', { name: 'No boards yet' })),
  ).toBeVisible();
}

async function setTheme(page: Page, theme: (typeof THEMES)[number]): Promise<void> {
  await page.evaluate((value) => localStorage.setItem('elysion.theme', value), theme);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

/** Waits until the template cards in view have drawn their pictures (a card out of view draws none yet). */
async function previewsDrawn(page: Page): Promise<void> {
  const previews = page.locator('app-template-preview');
  await expect(previews.first()).toBeAttached();
  await expect
    .poll(() =>
      previews.evaluateAll(async (hosts) => {
        const drawn = await Promise.all(
          hosts.map(
            (host) =>
              new Promise<boolean>((resolve) => {
                const observer = new IntersectionObserver(([entry]) => {
                  observer.disconnect();
                  const image = host.querySelector('img');
                  resolve(!entry?.isIntersecting || (!!image?.complete && image.naturalWidth > 0));
                });
                observer.observe(host.parentElement ?? host);
              }),
          ),
        );
        return drawn.every(Boolean);
      }),
    )
    .toBe(true);
}

const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`${name}.png`, {
    animations: 'disabled',
    caret: 'hide',
    mask: counts(page),
    maxDiffPixelRatio: 0.002,
  });

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  await a.emulateMedia({ reducedMotion: 'reduce' });
  await openBoardList(a);
  // The first load asks for the sample board (#960); the second one lists it and reads its hint, when this login made it.
  await listReady(a);
  await openBoardList(a);
  await listReady(a);
  const hint = a.getByRole('complementary', { name: 'Getting started' });
  if (await hint.isVisible()) await hint.getByRole('button', { name: 'Dismiss' }).click();
  // A person without any board sees the first-run empty list, not the empty room: keep one board outside the room.
  if (await a.getByRole('heading', { name: 'No boards yet' }).isVisible()) {
    await createBoard(a, BOARD_OUTSIDE);
    await openBoardList(a);
  }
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
    await listReady(a);
    await deleteBoardsNamed(a, BOARD_OUTSIDE);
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
      mask: counts(a),
      maxDiffPixelRatio: 0.002,
    });

    await a
      .getByRole('button', { name: /New board/ })
      .first()
      .click();
    await a.getByRole('textbox', { name: 'Board name' }).fill(BOARD_A);
    await expect(a.getByRole('dialog')).toBeVisible();
    await previewsDrawn(a);
    await shot(a, `new-board-dialog-${theme}`);
    await a.getByRole('button', { name: 'Create' }).click();
    await expect(a).toHaveURL(/\/board\/[0-9a-f-]+$/);
    await expect(a.getByText('Connected', { exact: true })).toBeVisible();
    await canvasSynced(a);

    // The board page: the top bar and the menus; the board is empty, canvas drawings are not compared.
    await shot(a, `board-${theme}`);
    await openBoardMenu(a);
    await shot(a, `board-menu-${theme}`);
    await a.keyboard.press('Escape');
    await a.getByRole('button', { name: /^Share/ }).click();
    await expect(a.getByRole('dialog')).toBeVisible();
    const members = a.getByRole('dialog').getByRole('region', { name: 'Members' });
    await expect(members.getByText(emailOf(USER_A))).toBeVisible();
    await shot(a, `share-dialog-${theme}`);
    await a.keyboard.press('Escape');

    // The filled list: two boards in the room; the dates and the previews are masked.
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
