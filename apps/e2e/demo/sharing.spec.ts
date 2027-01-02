import { expect, test } from './fixtures.js';
import { boardReady, createBoard, openDemo } from './helpers.js';

test('a board is shared with a person, and an invitation link is opened', async ({ page }) => {
  await openDemo(page);
  await createBoard(page, 'Demo sharing');
  await page.getByRole('button', { name: /^Share/ }).click();
  const dialog = page.getByRole('dialog', { name: /^Share/ });
  const members = dialog.getByRole('region', { name: 'Members' });

  await dialog.getByRole('combobox', { name: 'Person' }).fill('emil');
  await dialog.getByRole('option', { name: /Emil Larsen/ }).click();
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(members).toContainText('emil.larsen@example.com');

  await dialog.getByRole('button', { name: 'Create link' }).click();
  const link = await dialog.getByRole('textbox', { name: 'New link' }).inputValue();
  expect(link).toContain('/elysion/demo/en/#/invite/');

  await page.goto(link);
  await expect(page).toHaveURL(/#\/board\/[0-9a-f-]+$/);
  await boardReady(page);
  // The owner, the person added above, and a made-up person who joined with the link.
  await page.getByRole('button', { name: /^Share/ }).click();
  await expect(members.getByRole('listitem')).toHaveCount(3);
});
