import { type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { expect, test } from './fixtures.js';
import {
  boardCards,
  boardReady,
  createBoard,
  drawRectangle,
  openDemo,
  userButton,
} from './helpers.js';

/**
 * Opens every page and dialog the demo offers, so that a new call of the app fails here (the fixture) without a test of
 * its own. Add a new page or dialog of the app to this walk.
 */
const dialog = (page: Page, name: RegExp | string) => page.getByRole('dialog', { name });
const close = (page: Page) => page.keyboard.press('Escape');

/** Every tab of the Share dialog, then closes it. */
async function walkShare(page: Page): Promise<void> {
  const share = dialog(page, /^Share/);
  await expect(share.getByRole('region', { name: 'Members' }).getByRole('status')).toHaveCount(0);
  await share.getByRole('combobox', { name: 'Person' }).fill('an');
  await expect(share.getByRole('option').first()).toBeVisible();
  await close(page);
  await share.getByRole('tab', { name: 'History' }).click();
  await expect(share.getByRole('tabpanel', { name: 'History' }).getByRole('status')).toHaveCount(0);
  await share.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(share).toHaveCount(0);
}

test('every page and dialog of the board list', async ({ page }) => {
  await openDemo(page);
  await openDemo(page, 'favorites');
  await expect(boardCards(page, 'Welcome to Elysion')).toHaveCount(1);
  await openDemo(page, 'rooms/none');
  await expect(boardCards(page, 'Welcome to Elysion')).toHaveCount(1);
  await openDemo(page);

  await userButton(page).click();
  await expect(page.getByRole('menu', { name: 'Account' })).toBeVisible();
  await userButton(page).click();

  await page.getByRole('button', { name: 'New board', exact: true }).click();
  // The pictures of the templates come with calls of their own, those of the tiles in view only.
  await expect(dialog(page, 'New board').locator('app-template-preview img')).toHaveCount(7);
  await close(page);

  await page.getByRole('searchbox', { name: 'Search boards' }).fill('sprint');
  await expect(boardCards(page, 'Sprint planning')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search boards' }).fill('');

  await boardCards(page, 'Sprint planning')
    .getByRole('button', { name: /^Duplicate/ })
    .click();
  // A copy opens at once.
  await boardReady(page);
  await openDemo(page);
  await expect(page.locator('ul.boards > li')).toHaveCount(5);
  await boardCards(page, 'Story mapping')
    .getByRole('button', { name: /^(Add|Remove) .*favorite/i })
    .click();
  await boardCards(page, 'Sprint planning')
    .first()
    .getByRole('button', { name: /^Delete/ })
    .click();
  await page
    .getByRole('alertdialog', { name: 'Confirm delete' })
    .getByRole('button', { name: 'Cancel' })
    .click();

  await page.getByRole('link', { name: /^Team Phoenix/ }).click();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByRole('textbox', { name: 'Room name' }).fill('Team Renamed');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Team Renamed' })).toBeVisible();

  await page.getByRole('button', { name: 'Members' }).click();
  const groups = dialog(page, /^Share/).getByRole('region', { name: 'Groups' });
  await groups.getByRole('combobox', { name: 'Group', exact: true }).fill('Design');
  await groups.getByRole('option', { name: /Design Guild/ }).click();
  await groups.getByRole('button', { name: 'Add', exact: true }).click();
  await walkShare(page);

  // Two boards: the export starts without asking and opens each board in turn.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export room' }).click();
  await download;
  await page.getByRole('button', { name: 'Delete room' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete room' }).click();
  await expect(page.getByRole('link', { name: /^Team Renamed/ })).toHaveCount(0);
});

const boardButton = (page: Page) => page.getByRole('button', { name: 'Board', exact: true });

/** Opens the board menu, once the last choice has closed it: a menu that is still closing would swallow the next one. */
async function boardMenu(page: Page): Promise<void> {
  await expect(boardButton(page)).toHaveAttribute('aria-expanded', 'false');
  await boardButton(page).click();
}

test('every panel and dialog of a board, and the pages of a link', async ({ page }) => {
  await openDemo(page);
  const url = await createBoard(page, 'Demo walk');
  await drawRectangle(page, 400, 250);

  // The name of a field, of the one element there is.
  await page.keyboard.press('Control+a');
  await page.getByTestId('elysion-menu').click();
  await page.getByRole('menuitem', { name: 'Field name…' }).click();
  const field = dialog(page, 'Field name');
  await field.getByRole('button', { name: 'Cancel' }).click();
  await expect(field).toHaveCount(0);

  // Templates: the list, saving the board as one, using it and deleting it.
  await boardMenu(page);
  await page.getByRole('button', { name: /^Templates/ }).click();
  const templates = page.getByRole('menu', { name: 'Templates' });
  await templates.getByRole('menuitem', { name: 'Save board as template…' }).click();
  const save = page.getByRole('form', { name: 'Save as template' });
  await save.getByRole('textbox', { name: 'Template name' }).fill('Demo template');
  await save.getByRole('button', { name: /^Save/ }).click();
  await expect(save).toHaveCount(0);
  await boardMenu(page);
  await page.getByRole('button', { name: /^Templates/ }).click();
  await templates.getByRole('menuitem', { name: /^Demo template/ }).click();
  await expect(templates).toHaveCount(0);
  // The board has content, so it asks where the template goes.
  const question = page.getByRole('alertdialog', { name: 'Add a template' });
  await question.getByRole('button', { name: 'Add beside' }).click();
  await expect(question).toHaveCount(0);
  await boardMenu(page);
  await page.getByRole('button', { name: /^Templates/ }).click();
  await templates.getByRole('menuitem', { name: 'Delete the template Demo template' }).click();
  await templates.getByRole('menuitem', { name: /Delete “Demo template”/ }).click();
  await expect(templates.getByText('Demo template')).toHaveCount(0);
  await boardButton(page).click();

  await boardMenu(page);
  await page.getByRole('button', { name: /^Export/ }).click();
  await expect(page.getByRole('menu', { name: 'Export' })).toBeVisible();
  await boardButton(page).click();

  await boardMenu(page);
  await page.getByRole('button', { name: /^Library/ }).click();
  await expect(page.locator('.layer-ui__library')).toBeVisible();

  await boardMenu(page);
  await page.getByRole('button', { name: /^History/ }).click();
  const history = page.getByRole('complementary', { name: 'History' });
  await history.getByRole('button', { name: 'Save version' }).click();
  await page.keyboard.press('Enter');
  await history
    .getByRole('button', { name: /^Rename/ })
    .first()
    .click();
  await history.getByRole('textbox', { name: /^Rename/ }).fill('Renamed version');
  await page.keyboard.press('Enter');
  await history.getByRole('button', { name: 'Open as new board: Renamed version' }).click();
  await expect(page.getByRole('button', { name: /Rename the board Demo walk \(/ })).toBeVisible();
  await boardReady(page);
  // A new page, so that the panel is closed and the board is the one with the version.
  await openDemo(page);
  await page.goto(url);
  await boardReady(page);
  await page.keyboard.press('Alt+h');
  await history.getByRole('button', { name: 'Delete Renamed version' }).click();
  await history.getByRole('button', { name: 'Delete version' }).click();
  await expect(history.getByText('Renamed version')).toHaveCount(0);
  await page.keyboard.press('Alt+h');

  // Facilitation: timer, voting, agenda, presenting.
  await page.getByRole('button', { name: /^Timer/ }).click();
  await page
    .getByRole('group', { name: 'Start a timer' })
    .getByRole('button', { name: 'Start' })
    .click();
  await page.getByRole('button', { name: 'Stop the timer' }).click();
  await page.getByRole('button', { name: /^Voting/ }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: /^Voting/ }).click();
  await page.getByRole('button', { name: 'End voting' }).click();
  const results = dialog(page, /^Results/);
  await results.getByRole('button', { name: /^Clear/ }).click();
  await results.getByRole('button', { name: 'Yes, clear the results' }).click();
  await expect(results).toHaveCount(0);
  await page.keyboard.press('Alt+a');
  await expect(page.getByRole('complementary', { name: 'Agenda' })).toBeVisible();
  await page.keyboard.press('Alt+a');
  await page.getByRole('button', { name: /^Present/ }).click();
  await expect(page.getByRole('menu', { name: 'Present' })).toBeVisible();
  await close(page);

  await page.getByTestId('elysion-tool-comments').click();
  await expect(page.getByRole('complementary', { name: 'Comments' })).toBeVisible();
  await page.getByTestId('elysion-tool-comments').click();
  await page.getByTestId('elysion-help').click();
  await expect(page.locator('.HelpDialog')).toBeVisible();
  // Escape closes it once it has taken the focus.
  await expect(page.locator('.HelpDialog :focus')).toHaveCount(1);
  await close(page);
  await expect(page.locator('.HelpDialog')).toHaveCount(0);

  await page.getByRole('button', { name: /^Share/ }).click();
  await walkShare(page);

  // The pages of a board that is not there and of a link nobody made.
  await openDemo(page);
  await page.goto('./en/#/board/00000000-0000-4000-8000-000000000000');
  await expect(page.getByRole('heading', { name: 'Board not found' })).toBeVisible();
  await page.goto('./en/#/invite/nobody-made-this-link');
  await expect(page.getByRole('heading', { name: 'This link is not valid' })).toBeVisible();
});

test('the introduction, an export, an import and a comment with a mention', async ({ page }) => {
  await openDemo(page);
  await boardCards(page, 'Welcome to Elysion').getByRole('link').click();
  await boardReady(page);
  await expect(page.getByRole('region', { name: 'Introduction' })).toBeVisible();

  await boardMenu(page);
  await page.getByRole('button', { name: /^Export/ }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: /PDF/ }).click();
  await download;

  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'notes.excalidraw',
      mimeType: 'application/json',
      buffer: Buffer.from('{"type":"excalidraw","elements":[]}'),
    });
  await page
    .getByRole('alertdialog', { name: 'Confirm import' })
    .getByRole('button', { name: 'Cancel' })
    .click();

  // A PDF has a dialog of its own, with a picture of each page.
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'notes.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(await pdf.save()),
    });
  const pdfImport = dialog(page, /notes\.pdf/);
  await expect(pdfImport.locator('img')).toHaveCount(1);
  await pdfImport.getByRole('button', { name: 'Cancel' }).click();
  await expect(pdfImport).toHaveCount(0);

  // A thread on a point of the board, which offers the members of the board after an "@".
  await openDemo(page);
  await boardCards(page, 'Sailboat retrospective').getByRole('link').click();
  await boardReady(page);
  await page.getByTestId('elysion-tool-comments').click();
  const comments = page.getByRole('complementary', { name: 'Comments' });
  await expect(comments).toBeVisible();
  await page.locator('elysion-canvas').click({ position: { x: 300, y: 500 } });
  const text = comments.getByRole('combobox').or(comments.getByRole('textbox')).first();
  await text.pressSequentially('Hello @');
  await expect(page.getByRole('listbox').getByRole('option').first()).toBeVisible();
});
