import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';
import { boardCards, boardReady, exported, openDemo } from './helpers.js';

/**
 * Templates in groups (#1367): what only a browser can tell. The arrow keys of the radio group cross the groups, the
 * dialog keeps its title, name field and buttons in view, and axe passes for the dialog and the menu in both themes.
 */
const GROUPS = ['Basics', 'Retrospectives', 'Planning and workshops'];

async function expectNoViolations(page: Page, selector: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}

const newBoard = (page: Page) => page.getByRole('button', { name: 'New board', exact: true });

for (const theme of ['light', 'dark'] as const) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });

    test('the dialog and the menu show the groups and pass axe', async ({ page }) => {
      await openDemo(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await newBoard(page).click();
      const dialog = page.getByRole('dialog', { name: 'New board' });
      for (const name of GROUPS) {
        await expect(dialog.getByRole('group', { name, exact: true })).toBeVisible();
      }
      await expect(dialog.locator('app-template-preview img').first()).toBeVisible();
      await expectNoViolations(page, '.create');
      await page.keyboard.press('Escape');

      // An example board with content: an empty board cannot be saved as a template. One of one's own has a group and a
      // delete button in the menu.
      await boardCards(page, 'Sprint planning').getByRole('link').click();
      await boardReady(page);
      await expect.poll(async () => (await exported(page)).elements.length).toBeGreaterThan(0);
      await page.getByRole('button', { name: 'Board', exact: true }).click();
      await page.getByRole('button', { name: /^Templates/ }).click();
      const menu = page.getByRole('menu', { name: 'Templates' });
      await menu.getByRole('menuitem', { name: 'Save board as template…' }).click();
      const save = page.getByRole('form', { name: 'Save as template' });
      await save.getByRole('textbox', { name: 'Template name' }).fill('Own');
      await save.getByRole('button', { name: /^Save/ }).click();
      await expect(save).toHaveCount(0);
      await page.getByRole('button', { name: 'Board', exact: true }).click();
      await page.getByRole('button', { name: /^Templates/ }).click();
      for (const name of [...GROUPS, 'My templates']) {
        await expect(menu.getByRole('group', { name, exact: true })).toBeVisible();
      }
      await expectNoViolations(page, 'app-template-menu .menu');
    });
  });
}

// 390 px wide, and a 1280 by 800 window at 200 % zoom, which leaves 640 by 400 CSS pixels.
for (const viewport of [
  { width: 390, height: 844 },
  { width: 640, height: 400 },
]) {
  test(`at ${viewport.width} by ${viewport.height} only the templates scroll; the arrow keys cross the groups`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openDemo(page);
    await newBoard(page).click();
    const dialog = page.getByRole('dialog', { name: 'New board' });
    const radios = dialog.getByRole('radio');
    await expect(radios).toHaveCount(10);

    await radios.first().focus();
    for (let i = 1; i < 10; i++) await page.keyboard.press('ArrowDown');

    await expect(radios.last()).toBeChecked();
    await expect(radios.last()).toBeInViewport();
    for (const part of [
      dialog.getByRole('heading', { name: 'New board' }),
      dialog.getByRole('textbox', { name: 'Board name' }),
      dialog.getByRole('button', { name: 'Create' }),
      dialog.getByRole('button', { name: 'Cancel' }),
    ]) {
      await expect(part).toBeInViewport({ ratio: 1 });
    }
  });
}
