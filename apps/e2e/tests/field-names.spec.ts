import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  boardElements,
  createBoard,
  deleteBoardsNamed,
  elementCount,
  login,
  openBoardList,
} from './helpers.js';

/**
 * "Show field names" (#1380): a click on the label of a locked area opens the dialog. Needs the real canvas below the
 * label, which the component tests do not have.
 */
const BOARD = 'E2E field names';

let a: Page;

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  await openBoardList(a);
  await createBoard(a, BOARD);
});

test.afterAll(async () => {
  if (a) {
    await openBoardList(a);
    await deleteBoardsNamed(a, BOARD);
  }
  await a?.context().close();
});

test('the label of a locked area opens its dialog, and the area stays locked and in place', async () => {
  await a.evaluate(async () => {
    const canvas = document.querySelector<
      HTMLElement & { insertFile(file: Blob): Promise<number> }
    >('elysion-canvas')!;
    const area = {
      id: 'area',
      type: 'rectangle',
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      locked: true,
      customData: { elysionSlot: 'Wind' },
    };
    await canvas.insertFile(
      new Blob([JSON.stringify({ type: 'excalidraw', version: 2, elements: [area] })]),
    );
  });
  await expect.poll(() => elementCount(a)).toBe(1);
  const [before] = await boardElements(a);

  await a.getByRole('button', { name: 'Canvas menu' }).click();
  await a.getByRole('menuitemcheckbox', { name: 'Show field names' }).click();
  await a.keyboard.press('Escape');
  await a.getByRole('button', { name: 'Wind', exact: true }).click();

  const name = a.getByRole('textbox', { name: 'Name', exact: true });
  await expect(name).toHaveValue('Wind');
  await name.fill('Anchor');
  await name.press('Enter');
  await expect(a.getByRole('button', { name: 'Anchor', exact: true })).toBeFocused();
  const [after] = await boardElements(a);
  expect(after).toMatchObject({ x: before.x, y: before.y, locked: true });
});
