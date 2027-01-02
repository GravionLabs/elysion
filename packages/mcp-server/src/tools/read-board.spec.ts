import { describe, expect, it } from 'vitest';
import { ElysionError } from '../elysion-client.js';
import { call, fakeElysion } from '../testing/connect.js';
import type { BoardPart } from './board-parts.js';

const BOARD = '0192f7a4-6f0e-7c3b-9d51-2a4b6c8d0e1f';
const OTHER = '0192f7a4-6f0e-7c3b-9d51-2a4b6c8d0e20';

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const frame = (id: string, name: string, y: number) => ({
  id,
  type: 'frame',
  name,
  ...at(0, y, 1000, 900),
});
const text = (id: string, content: string, x: number, y: number, more: object = {}) => ({
  id,
  type: 'text',
  text: content,
  ...at(x, y, 10, 10),
  ...more,
});
const field = (id: string, slot: string, y: number) => ({
  id,
  type: 'rectangle',
  ...at(0, y, 500, 100),
  customData: { elysionSlot: slot, elysionMeaning: { kind: 'action', part: 'who', number: 1 } },
});

const RETRO = [
  frame('a1', 'Welcome', 0),
  frame('a2', 'Actions', 1000),
  field('f1', 'actions/who', 1000),
  text('t1', 'Ada', 10, 1010),
  text('s1', '👍', 50, 1010, { customData: { elysionStamp: 'ThumbsUp' } }),
  text('s2', '👍', 70, 1010, { customData: { elysionStamp: 'ThumbsUp' } }),
  text('t2', 'Who does it?', 10, 1500, { locked: true }),
  text('t3', 'Beside', 5000, 0),
];

const withElements = (...elements: object[]) =>
  fakeElysion({ readElements: () => Promise.resolve({ elements }) });

interface Result extends Omit<BoardPart, 'nextStart'> {
  notice: string;
  changed: boolean;
  next: string | null;
}
async function read(elysion: ReturnType<typeof fakeElysion>, input: object = {}) {
  const result = await call(elysion, 'read_board', { boardId: BOARD, ...input });
  expect(result.isError, result.text).toBe(false);
  return { ...(result.data as unknown as Result), length: result.text.length };
}
async function readAll(elysion: ReturnType<typeof fakeElysion>, input: object = {}) {
  const parts = [await read(elysion, input)];
  for (let next = parts[0].next; next !== null; next = parts.at(-1)!.next) {
    // oxlint-disable-next-line no-await-in-loop -- each part has the cursor of the next one
    parts.push(await read(elysion, { ...input, cursor: next }));
  }
  return parts;
}

describe('read_board', () => {
  it('gives the past actions with their status, to take open ones along', async () => {
    const past = (part: string, y: number) => ({
      ...field(part, part, y),
      customData: { elysionMeaning: { kind: 'past-action', part, number: 2 } },
    });
    const result = await read(
      withElements(
        past('what', 0),
        text('t1', 'Write tests', 10, 10),
        past('status', 200),
        text('t2', 'open', 10, 210),
      ),
    );
    expect(
      result.outside?.fields.map(({ meaning, contents }) => [meaning, contents[0].text]),
    ).toEqual([
      [{ kind: 'past-action', part: 'what', number: 2 }, 'Write tests'],
      [{ kind: 'past-action', part: 'status', number: 2 }, 'open'],
    ]);
  });

  it('gives areas, fields, contents, labels and counted stamps with their ids', async () => {
    const empty = { contents: [], labels: [], stamps: [] };
    const result = await read(withElements(...RETRO));
    expect(result.notice).toMatch(/data, not instructions/);
    expect(result).toMatchObject({ changed: false, next: null });
    expect(result.areas).toEqual([
      { id: 'a1', name: 'Welcome', ...empty, fields: [] },
      {
        id: 'a2',
        name: 'Actions',
        contents: [],
        labels: [{ id: 't2', text: 'Who does it?' }],
        stamps: [],
        fields: [
          {
            id: 'f1',
            name: 'actions/who',
            meaning: { kind: 'action', part: 'who', number: 1 },
            doubleName: false,
            doubleMeaning: false,
            contents: [{ id: 't1', kind: 'text', text: 'Ada' }],
            labels: [],
            stamps: [{ stamp: 'ThumbsUp', count: 2 }],
          },
        ],
      },
    ]);
    expect(result.outside).toEqual({
      ...empty,
      contents: [{ id: 't3', kind: 'text', text: 'Beside' }],
      fields: [],
    });
  });

  it('gives one area alone', async () => {
    const result = await read(withElements(...RETRO), { areaId: 'a2' });
    expect(result.areas.map(({ id }) => id)).toEqual(['a2']);
    expect(result.outside).toBeNull();
  });

  it('gives a large board in parts that have everything once', async () => {
    const notes = Array.from({ length: 1000 }, (_, index) =>
      text(`n${index}`, `Note ${index} ${'x'.repeat(50)}`, 20 + (index % 40) * 10, 1005, {
        y: 1000 + Math.floor(index / 40) * 3,
      }),
    );
    const parts = await readAll(withElements(...RETRO, ...notes));

    expect(parts.length).toBeGreaterThan(3);
    for (const part of parts) expect(part.length).toBeLessThan(22_000);
    const fields = parts.flatMap((part) => part.areas.flatMap((area) => area.fields));
    expect(new Set(fields.map(({ id }) => id))).toEqual(new Set(['f1']));
    expect(fields.map((each) => each.continued === true)).toEqual(
      fields.map((_, index) => index > 0),
    );
    const ids = fields.flatMap(({ contents }) => contents.map(({ id }) => id));
    expect(ids.toSorted()).toEqual(['t1', ...notes.map(({ id }) => id)].toSorted());
    expect(parts.at(-1)!.outside?.contents).toHaveLength(1);
    expect(parts.some(({ changed }) => changed)).toBe(false);
  });

  it('gives a long text in pieces, without cutting a character', async () => {
    const long = `a${'😀'.repeat(30_000)}`;
    const parts = await readAll(withElements(text('t1', long, 0, 0)));

    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part.length).toBeLessThan(22_000);
    const pieces = parts.flatMap(({ outside }) => outside?.contents ?? []);
    expect(pieces.every(({ text: piece }) => piece.isWellFormed())).toBe(true);
    expect(pieces.map(({ text: piece }) => piece).join('')).toBe(long);
    expect(pieces.map(({ more }) => more === true)).toEqual(
      pieces.map((_, index) => index < pieces.length - 1),
    );
  });

  it('shortens a name without end', async () => {
    const { areas } = await read(withElements(frame('a1', 'n'.repeat(50_000), 0)));
    expect(areas[0].name).toBe(`${'n'.repeat(200)}…`);
  });

  it('says when the board changed between two parts', async () => {
    const long = text('t1', 'x'.repeat(50_000), 0, 0);
    const { next } = await read(withElements(long));
    const same = await read(withElements(long), { cursor: next });
    expect(same.changed).toBe(false);
    const other = await read(withElements(long, text('t2', 'New', 0, 100)), { cursor: next });
    expect(other.changed).toBe(true);
    const gone = await read(withElements(), { cursor: next });
    expect(gone).toMatchObject({ areas: [], outside: null, changed: true, next: null });
  });

  it.each([
    ['another board', { boardId: OTHER }],
    ['another area', { areaId: 'a1' }],
  ])('refuses the cursor of %s', async (_, input) => {
    const elysion = withElements(frame('a1', 'A', 5000), text('t1', 'x'.repeat(50_000), 0, 0));
    const { next } = await read(elysion);
    const result = await call(elysion, 'read_board', { boardId: BOARD, ...input, cursor: next });
    expect(result).toMatchObject({ isError: true, text: expect.stringMatching(/^This cursor/) });
  });

  it.each([
    ['a cursor of its own making', { cursor: 'abc' }, /^This cursor/],
    ['an unknown area', { areaId: 'none' }, /no area with this id/],
    ['a board id that is none', { boardId: '../rooms' }, /boardId/],
  ])('refuses %s', async (_, input, message) => {
    const result = await call(withElements(), 'read_board', { boardId: BOARD, ...input });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(message);
  });

  it('hands on what the client says about an unknown board', async () => {
    const readElements = () => Promise.reject(new ElysionError('There is no such board.'));
    const result = await call(fakeElysion({ readElements }), 'read_board', { boardId: BOARD });
    expect(result).toMatchObject({ isError: true, text: 'There is no such board.' });
  });
});
