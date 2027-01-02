import { createRequire } from 'node:module';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  type BoardElement,
  boardElements,
  deleteBoardsNamed,
  login,
  nextFrames,
  openBoard,
  openBoardList,
} from './helpers.js';
import { BASE_URL } from './stack.js';

/**
 * The MCP server (#1389, #1390), started as an MCP client does, against the running stack: a field that it filled is shown inside its
 * shape, and a person can edit the text and move the field. Only the canvas can show that; the rules are tested in
 * `packages/board-fields`.
 */
test.describe.configure({ mode: 'serial' });

const NAME = `E2E MCP ${Date.now()}`;
const PROGRAM = createRequire(import.meta.url).resolve('@elysion/mcp-server/dist/main.js');
const LONG =
  'Die Übergabe zwischen Entwicklung und Betrieb beschreiben, mit einer Checkliste für jede Auslieferung, und sie beim nächsten Rückblick gemeinsam prüfen: Was fehlt noch, was ist überflüssig?';

let a: Page;
let secret: string;
let program: Client;

async function use<T>(name: string, input: object): Promise<T> {
  const result = await program.callTool({ name, arguments: { ...input } });
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  return result.structuredContent as T;
}

/** Puts an element on a board, as a script does. */
async function seed(boardId: string, element: object): Promise<void> {
  const response = await fetch(`${BASE_URL}/public/v1/boards/${boardId}/elements`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: JSON.stringify({ elements: [element] }),
  });
  expect(response.status).toBe(200);
}

const textIn = (elements: BoardElement[], shape: string) =>
  elements.find(({ type, containerId }) => type === 'text' && containerId === shape)!;

function expectInside(elements: BoardElement[], shape: string): void {
  const outer = elements.find(({ id }) => id === shape)!;
  const text = textIn(elements, shape);
  expect(text.x).toBeGreaterThanOrEqual(outer.x);
  expect(text.y).toBeGreaterThanOrEqual(outer.y);
  expect(text.x + text.width).toBeLessThanOrEqual(outer.x + outer.width);
  expect(text.y + text.height).toBeLessThanOrEqual(outer.y + outer.height);
}

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  await a.goto('/settings/tokens');
  await a.getByRole('textbox', { name: 'Name', exact: true }).fill(NAME);
  await a.getByRole('checkbox', { name: /boards:write/ }).check();
  await a.getByLabel('Expires after').selectOption('7');
  await a.getByRole('button', { name: 'Create token' }).click();
  const field = a.getByLabel('New access token');
  await expect(field).toHaveValue(/^elp_/);
  secret = await field.inputValue();

  program = new Client({ name: 'e2e', version: '1.0.0' });
  await program.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [PROGRAM],
      env: { ELYSION_URL: BASE_URL, ELYSION_TOKEN: secret },
    }),
  );
});

test.afterAll(async () => {
  await program?.close();
  if (a) {
    await openBoardList(a);
    await deleteBoardsNamed(a, NAME);
    await a.goto('/settings/tokens');
    await expect(a.getByRole('heading', { name: 'Access tokens', level: 1 })).toBeVisible();
    const revoke = a.getByRole('button', { name: `Revoke ${NAME}`, exact: true });
    await revoke.click();
    await a.getByRole('dialog').getByRole('button', { name: 'Revoke', exact: true }).click();
    await expect(revoke).toHaveCount(0);
  }
  await a?.context().close();
});

test('a board made from a template opens at the address of the result', async () => {
  const { templates } = await use<{ templates: { id: string; name: string }[] }>('list_templates', {
    language: 'de',
  });
  const board = await use<{ id: string; url: string }>('create_board', {
    name: NAME,
    templateId: templates.find(({ name }) => name === 'Segelboot-Retrospektive')!.id,
    language: 'de',
  });
  expect(board.url).toBe(`${BASE_URL}/board/${board.id}`);
  await openBoard(a, board.url);
  expect((await boardElements(a)).map(({ text }) => text)).toContain('An Bord gehen');
});

test('a filled field is edited and moved like every other text in a shape', async () => {
  const board = await use<{ id: string; url: string }>('create_board', { name: NAME });
  const field = {
    id: 'field',
    type: 'rectangle',
    x: 0,
    y: 0,
    width: 500,
    height: 200,
    backgroundColor: '#ffffff',
    roughness: 0,
    customData: { elysionSlot: 'action' },
  };
  await seed(board.id, field);
  await openBoard(a, board.url);

  // The board is open: the text appears without a reload.
  const fields = [{ name: 'action', text: LONG }];
  await use('fill_fields', { boardId: board.id, fields });
  await expect.poll(async () => (await boardElements(a)).length).toBe(2);
  const before = await boardElements(a);
  expectInside(before, 'field');
  const filled = textIn(before, 'field');

  // The view opens with the whole board in the middle.
  const canvas = (await a.locator('elysion-canvas').boundingBox())!;
  const center = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 };
  await a.mouse.dblclick(center.x, center.y);
  const editor = a.locator('textarea.excalidraw-wysiwyg');
  await expect(editor).toHaveValue(LONG);
  await editor.press('Control+End');
  await editor.pressSequentially(' Ja!');
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect
    .poll(async () => textIn(await boardElements(a), 'field').text?.replaceAll('\n', ' '))
    .toBe(`${LONG} Ja!`);
  const edited = await boardElements(a);
  expect(edited).toHaveLength(2);
  expectInside(edited, 'field');
  expect(textIn(edited, 'field')).toMatchObject({ id: filled.id, fontSize: filled.fontSize });
  // The text had the size that the canvas gives it: the shape did not have to grow.
  expect(edited.find(({ id }) => id === 'field')).toMatchObject({ width: 500, height: 200 });

  await a.mouse.click(canvas.x + canvas.width / 2, canvas.y + canvas.height - 120);
  await a.mouse.click(center.x, center.y);
  await a.keyboard.press('ArrowRight');
  await nextFrames(a);
  await expect
    .poll(async () => (await boardElements(a)).find(({ id }) => id === 'field')!.x)
    .toBeGreaterThan(0);
  const moved = await boardElements(a);
  const shift = moved.find(({ id }) => id === 'field')!.x;
  expect(textIn(moved, 'field').x - textIn(edited, 'field').x).toBeCloseTo(shift);

  // Notes next to it, in an area that has room for two in a row.
  const area = { id: 'area', type: 'frame', name: 'Ideen', x: 0, y: 400, width: 500, height: 200 };
  await seed(board.id, area);
  const notes = await use<{ written: { id: string }[]; notWritten: object[] }>('add_notes', {
    boardId: board.id,
    place: { name: 'ideen' },
    texts: ['Ada', 'Grace', 'Kim'],
    color: 'blue',
  });
  expect(notes.written).toHaveLength(2);
  expect(notes.notWritten).toHaveLength(1);
  await expect.poll(async () => (await boardElements(a)).length).toBe(7);
  const all = await boardElements(a);
  for (const { id } of notes.written) {
    expectInside(all, id);
    expect(all.find((element) => element.id === id)).toMatchObject({ backgroundColor: '#93bafa' });
  }
});

test('the actions of a filled retrospective appear in a new one that is open', async () => {
  const { templates } = await use<{ templates: { id: string; name: string }[] }>('list_templates', {
    language: 'en',
  });
  const templateId = templates.find(({ name }) => name === 'Big retrospective')!.id;
  const create = (language: string) =>
    use<{ id: string; url: string }>('create_board', { name: NAME, templateId, language });
  const old = await create('en');
  const next = await create('de');
  const action = (part: string, number: number, text: string) => ({
    meaning: { kind: 'action', part, number },
    text,
  });
  const filled = await use<{ notWritten: object[] }>('fill_fields', {
    boardId: old.id,
    fields: [
      action('what', 1, 'Write a checklist'),
      action('who', 1, 'Ada'),
      action('by-when', 1, 'Friday'),
      action('what', 2, 'Pair on reviews'),
    ],
  });
  expect(filled.notWritten).toEqual([]);

  await openBoard(a, next.url);
  const before = (await boardElements(a)).length;
  const input = { fromBoardId: old.id, toBoardId: next.id };
  // A board is read as it was last saved, so the texts can take some seconds to be there.
  await expect
    .poll(
      async () => (await use<{ carried: object[] }>('preview_carry_over', input)).carried.length,
      { timeout: 30_000, intervals: [1000] },
    )
    .toBe(2);
  const { carried } = await use<{ carried: object[] }>('carry_over', input);
  expect(carried).toMatchObject([
    { number: 1, row: 1, who: 'Ada', whoNotWritten: null },
    { number: 2, row: 2, who: '' },
  ]);

  await expect.poll(async () => (await boardElements(a)).length).toBe(before + 3);
  const elements: (BoardElement & { customData?: Record<string, unknown> })[] =
    await boardElements(a);
  const textOf = (slot: string) => {
    const shape = elements.find(({ customData }) => customData?.['elysionSlot'] === slot)!;
    expectInside(elements, shape.id);
    return textIn(elements, shape.id).text;
  };
  expect(textOf('what-did-we-agree-on/1/action')).toBe('Write a checklist\nFriday');
  expect(textOf('what-did-we-agree-on/1/who')).toBe('Ada');
  expect(textOf('what-did-we-agree-on/2/action')).toBe('Pair on reviews');
});
