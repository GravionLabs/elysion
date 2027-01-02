import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  canvasSynced,
  chooseTheme,
  createBoard,
  deleteBoardsNamed,
  elementCount,
  expectAccessible,
  login,
  openBoardList,
  openBoardMenu,
  pickTemplate,
} from './helpers.js';

/**
 * Accessibility (#739): axe (WCAG 2.1 A and AA) on the board list, a room, the board page and each of its menus and
 * dialogs, in the light and in the dark theme. Excalidraw's canvas is the one known exception (`AXE_ALLOWLIST`).
 */
const BOARD = 'E2E accessibility';
const ROOM = 'E2E accessibility room';

let a: Page;

/** The open Webhooks tab with a webhook in it, turned on and off; the webhook is deleted again. */
async function expectWebhookAccessible(page: Page, where: string): Promise<void> {
  const panel = page.getByRole('tabpanel');
  await panel.getByLabel('URL', { exact: true }).fill('https://example.com/elysion');
  await panel.getByRole('button', { name: 'Add webhook' }).click();
  const remove = panel.getByRole('button', { name: 'Delete' });
  await expect(remove).toBeEnabled();
  await expectAccessible(page, `${where}, a webhook`);
  await panel.getByRole('button', { name: 'Turn off' }).click();
  await expect(panel.getByRole('button', { name: 'Turn on' })).toBeEnabled();
  await expectAccessible(page, `${where}, a webhook that is off`);
  await remove.click();
  await expect(remove).toHaveCount(0);
}

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
});

test.afterAll(async () => {
  if (a) {
    await openBoardList(a);
    await deleteBoardsNamed(a, BOARD);
    const room = a.getByRole('navigation', { name: 'Rooms' }).getByRole('link', { name: ROOM });
    if (await room.count()) {
      await room.click();
      await a.getByRole('button', { name: 'Delete room' }).click();
      await a.getByRole('alertdialog').getByRole('button', { name: 'Delete room' }).click();
    }
  }
  await a?.context().close();
});

test('the board list and a room', async () => {
  await openBoardList(a);
  await expectAccessible(a, 'the board list, no boards of ours');
  // The landmarks of the page: the rooms navigation and the main region.
  await expect(a.getByRole('navigation', { name: 'Rooms' })).toHaveCount(1);
  await expect(a.getByRole('main')).toHaveCount(1);

  await a.getByRole('button', { name: '+ New room' }).click();
  await expectAccessible(a, 'the board list with the new room form');
  await a.getByRole('textbox', { name: 'Room name' }).fill(ROOM);
  await a.getByRole('button', { name: 'Create', exact: true }).click();
  await a
    .getByRole('navigation', { name: 'Rooms' })
    .getByRole('link', { name: new RegExp(ROOM) })
    .click();
  await expectAccessible(a, 'a room');

  await a.getByRole('button', { name: 'Members' }).click();
  await expectAccessible(a, 'the members dialog of a room');
  await a.keyboard.press('Escape');

  // The app opens the list at the room that was open last: leave none behind for the other tests.
  await a.getByRole('button', { name: 'Delete room' }).click();
  await a.getByRole('alertdialog').getByRole('button', { name: 'Delete room' }).click();
  await expect(
    a.getByRole('navigation', { name: 'Rooms' }).getByRole('link', { name: ROOM }),
  ).toHaveCount(0);
});

test('the new board dialog and the board page with its menus', async () => {
  await openBoardList(a);
  await a
    .getByRole('button', { name: /New board/ })
    .first()
    .click();
  await expectAccessible(a, 'the new board dialog');
  await a.getByRole('textbox', { name: 'Board name' }).fill(BOARD);
  await pickTemplate(a, 'Welcome to Elysion');
  await a.getByRole('button', { name: 'Create' }).click();
  await expect(a.getByText('Connected', { exact: true })).toBeVisible();
  await canvasSynced(a);
  await expect.poll(() => elementCount(a)).toBeGreaterThan(0); // the template is on the board
  await expectAccessible(a, 'the board page');
  // The landmarks of the page: the top bar, the canvas as the main region.
  await expect(a.getByRole('banner')).toHaveCount(1);
  await expect(a.getByRole('main', { name: 'Board canvas' })).toHaveCount(1);

  await openBoardMenu(a);
  await expectAccessible(a, 'the board menu');
  await a.keyboard.press('Escape');
  // The menu is closed before `openBoardMenu` reads its state again (right after the key press it can still say open).
  await expect(a.getByRole('button', { name: 'Board', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  for (const [button, where] of [
    ['Templates', 'the templates menu'],
    ['Export', 'the export menu'],
    ['Timer', 'the timer menu'],
    ['Voting', 'the voting menu'],
  ] as const) {
    if (button === 'Templates' || button === 'Export') await openBoardMenu(a);
    await a.getByRole('button', { name: new RegExp(`^${button}`) }).click();
    await expectAccessible(a, where);
    await a.keyboard.press('Escape');
  }

  await a.getByRole('button', { name: /^Share/ }).click();
  await expectAccessible(a, 'the share dialog');
  for (const tab of ['History', 'Webhooks']) {
    await a.getByRole('tab', { name: tab }).click();
    await expect(a.getByRole('tabpanel').getByRole('status')).toHaveCount(0); // loaded
    await expectAccessible(a, `the share dialog, ${tab}`);
  }
  await expectWebhookAccessible(a, 'the share dialog');
  await a.keyboard.press('Escape');

  await a.getByTestId('elysion-sticky-color').click();
  await expectAccessible(a, 'the sticky note menu');
  await a.keyboard.press('Escape');

  await a.getByTestId('elysion-stamp-choose').click();
  await expectAccessible(a, 'the stamp menu');
  await a.keyboard.press('Escape');

  // The history panel (#846), opened with its shortcut and with a version saved by the keyboard.
  await a.keyboard.press('Alt+h');
  await expect(a.getByRole('complementary', { name: 'History' })).toBeVisible();
  await a.getByRole('button', { name: 'Save version' }).click();
  await a.getByRole('textbox', { name: 'Version name (optional)' }).fill('E2E version');
  await a.keyboard.press('Enter');
  await expect(a.getByText('E2E version')).toBeVisible();
  await expectAccessible(a, 'the history panel');
  await a.keyboard.press('Escape');
  await expect(a.getByRole('complementary', { name: 'History' })).toHaveCount(0);
});

test('the board page in the dark theme', async () => {
  await openBoardList(a);
  await createBoard(a, BOARD);
  await chooseTheme(a, 'Dark');
  await expectAccessible(a, 'the board page, dark theme');
  await a.locator('app-user-menu .user-button').click();
  await expectAccessible(a, 'the account menu, dark theme');
  await a.keyboard.press('Escape');
  await a.getByRole('button', { name: /^Share/ }).click();
  await expectAccessible(a, 'the share dialog, dark theme');
  for (const tab of ['History', 'Webhooks']) {
    await a.getByRole('tab', { name: tab }).click();
    await expect(a.getByRole('tabpanel').getByRole('status')).toHaveCount(0); // loaded
    await expectAccessible(a, `the share dialog, dark theme, ${tab}`);
  }
  await expectWebhookAccessible(a, 'the share dialog, dark theme');
  await a.keyboard.press('Escape');
  await openBoardList(a);
  await expectAccessible(a, 'the board list, dark theme');
});

test('the menus and dialogs work with the keyboard and give the focus back', async () => {
  await openBoardList(a);
  await createBoard(a, BOARD);

  for (const [button, menu] of [
    [/^Templates/, 'Templates'],
    [/^Export/, 'Export'],
  ] as const) {
    const trigger = a.getByRole('button', { name: button, exact: false }).filter({
      hasNot: a.locator('.title-button'),
    });
    await openBoardMenu(a);
    await trigger.first().focus();
    await a.keyboard.press('Enter');
    await expect(a.getByRole('menu', { name: menu })).toBeVisible();
    await a.keyboard.press('Escape');
    await expect(a.getByRole('menu', { name: menu })).toHaveCount(0);
    await expect(trigger.first()).toBeFocused();
  }

  // The next Escape closes the board menu and the focus goes back to its button.
  await a.keyboard.press('Escape');
  await expect(a.getByRole('group', { name: 'Board menu' })).toHaveCount(0);
  await expect(a.getByRole('button', { name: 'Board', exact: true })).toBeFocused();

  const share = a.getByRole('button', { name: /^Share/ });
  await share.focus();
  await a.keyboard.press('Enter');
  const dialog = a.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // The focus is inside the dialog, and Escape closes it and returns the focus to the button.
  await expect(dialog.locator(':focus')).toHaveCount(1);
  // Tab and Shift+Tab stay inside (#1087): more presses than the dialog has controls, both ways round.
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let press = 0; press < 30; press++) {
      await a.keyboard.press(key);
      await expect(dialog.locator(':focus')).toHaveCount(1);
    }
  }
  await a.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(share).toBeFocused();
});

test('a board card opens with the keyboard', async () => {
  await openBoardList(a);
  await createBoard(a, BOARD);
  await openBoardList(a);
  const card = a
    .getByRole('main')
    .getByRole('link', { name: new RegExp(BOARD) })
    .first();
  await card.focus();
  await expect(card).toBeFocused();
  await a.keyboard.press('Enter');
  await expect(a).toHaveURL(/\/board\/[0-9a-f-]+$/);
});

test('the connection status is announced and motion is switched off when asked for', async () => {
  await a.emulateMedia({ reducedMotion: 'reduce' });
  await openBoardList(a);
  await createBoard(a, BOARD);
  await expect(a.getByRole('status').filter({ hasText: 'Connected' })).toBeVisible();
  const duration = await a
    .getByRole('button', { name: /^Share/ })
    .evaluate((element) => getComputedStyle(element).transitionDuration);
  expect(['0s', '0.00001s', '1e-05s']).toContain(duration);
});
