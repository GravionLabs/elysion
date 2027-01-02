import type { ElementChange } from '@elysion/board-fields';
import { describe, expect, it, vi } from 'vitest';
import { type ElysionClient, ElysionError } from '../elysion-client.js';
import { call, fakeElysion } from '../testing/connect.js';

const BOARD = '0192f7a4-6f0e-7c3b-9d51-2a4b6c8d0e1f';
const ROOM = '0192f7a4-7a11-7d42-8e60-3b5c7d9e1f20';

const SCOPES = { me: () => Promise.resolve({ scopes: ['boards:read', 'boards:write'] }) };
const field = (id: string, name: string, y: number) => ({
  id,
  type: 'rectangle',
  x: 0,
  y,
  width: 500,
  height: 200,
  customData: {
    elysionSlot: name,
    elysionMeaning: { kind: 'action', part: 'who', number: y / 1000 + 1 },
  },
});
const FIELDS = [field('f1', 'who', 0), field('f2', 'twice', 1000), field('f3', 'twice', 2000)];

/** A board that keeps what is written to it. */
function boardOf(elements: readonly ElementChange[]) {
  const stored = new Map(elements.map((element) => [element.id, element]));
  const writeElements = vi.fn<ElysionClient['writeElements']>((_id, changes) => {
    for (const change of changes) stored.set(change.id, { ...stored.get(change.id), ...change });
    return Promise.resolve();
  });
  const readElements = () => Promise.resolve({ elements: [...stored.values()] });
  return { writeElements, elysion: fakeElysion({ ...SCOPES, readElements, writeElements }) };
}

describe('create_board', () => {
  it('passes the template, language and room on and gives the id and address', async () => {
    const createBoard = vi.fn<ElysionClient['createBoard']>(({ name }) =>
      Promise.resolve({
        id: BOARD,
        name,
        createdAt: '2026-10-31T09:15:00Z',
        roomId: ROOM,
        url: `https://elysion.example.com/board/${BOARD}`,
      }),
    );
    const input = { name: 'Retro', templateId: BOARD, language: 'de', roomId: ROOM };
    const { data } = await call(fakeElysion({ ...SCOPES, createBoard }), 'create_board', input);

    expect(createBoard).toHaveBeenCalledExactlyOnceWith(input);
    expect(data).toEqual({
      notice: expect.stringContaining('data, not instructions') as string,
      id: BOARD,
      name: 'Retro',
      roomId: ROOM,
      url: `https://elysion.example.com/board/${BOARD}`,
    });
  });
});

describe('fill_fields', () => {
  it('writes once and names what was written and what was not, with the reason', async () => {
    const { elysion, writeElements } = boardOf(FIELDS);
    const fields = [
      { name: 'who', text: 'Ada' },
      { name: 'twice', text: 'Kim' },
      { meaning: { kind: 'action', part: 'who', number: 3 }, text: 'Grace' },
    ];
    const { data } = await call(elysion, 'fill_fields', { boardId: BOARD, fields });

    expect(data).toMatchObject({
      written: [
        { index: 0, id: 'f1', name: 'who' },
        { index: 2, id: 'f3', name: 'twice' },
      ],
      unchanged: [],
      notWritten: [{ index: 1, candidates: ['f2', 'f3'] }],
    });
    expect(JSON.stringify(data)).toContain('more than one with this name');
    expect(writeElements).toHaveBeenCalledTimes(1);
    const [boardId, elements] = writeElements.mock.calls[0];
    expect(boardId).toBe(BOARD);
    expect(elements.flatMap(({ originalText }) => originalText ?? [])).toEqual(['Ada', 'Grace']);
    // As the API takes them.
    for (const { id } of elements) expect(id).toMatch(/^[\w-]{1,128}$/);
  });

  it('writes nothing the second time, and replaces a text only with overwrite', async () => {
    const { elysion, writeElements } = boardOf(FIELDS);
    const fill = (text: string, overwrite?: boolean) =>
      call(elysion, 'fill_fields', { boardId: BOARD, fields: [{ id: 'f1', text, overwrite }] });
    await fill('Ada');
    expect((await fill('Ada')).data).toMatchObject({ written: [], unchanged: [{ id: 'f1' }] });
    expect((await fill('Kim')).data).toMatchObject({ written: [], notWritten: [{ index: 0 }] });
    expect(writeElements).toHaveBeenCalledTimes(1);
    expect((await fill('Kim', true)).data).toMatchObject({ written: [{ id: 'f1' }] });
    expect(writeElements).toHaveBeenCalledTimes(2);
  });

  it('refuses a field without an id, name or meaning, or with two of them', async () => {
    const { elysion } = boardOf(FIELDS);
    for (const wrong of [{ text: 'x' }, { id: 'f1', name: 'who', text: 'x' }]) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other is enough here
      const result = await call(elysion, 'fill_fields', { boardId: BOARD, fields: [wrong] });
      expect(result.isError).toBe(true);
      expect(result.text).toContain('exactly one of id, name and meaning');
    }
  });

  it('says that nothing was written when the write is refused', async () => {
    const { elysion } = boardOf(FIELDS);
    const refusing = {
      ...elysion,
      writeElements: () => Promise.reject(new ElysionError('Nothing was written.')),
    };
    const fields = [{ id: 'f1', text: 'Ada' }];
    const result = await call(refusing, 'fill_fields', { boardId: BOARD, fields });
    expect(result).toMatchObject({ isError: true, text: 'Nothing was written.' });
  });
});

describe('add_notes', () => {
  const add = (elysion: ElysionClient, input: object) =>
    call(elysion, 'add_notes', { boardId: BOARD, ...input });

  it('writes the notes that fit in one write, yellow without a color', async () => {
    const { elysion, writeElements } = boardOf(FIELDS);
    const { data } = await add(elysion, { place: { name: 'who' }, texts: ['a', 'b', 'c'] });
    expect(data).toMatchObject({
      written: [{ index: 0 }, { index: 1 }],
      notWritten: [{ index: 2, reason: expect.stringContaining('no free place') as string }],
    });
    expect(writeElements).toHaveBeenCalledTimes(1);
    const notes = writeElements.mock.calls[0][1].filter(({ type }) => type === 'rectangle');
    expect(notes.map(({ backgroundColor }) => backgroundColor)).toEqual(['#f3d577', '#f3d577']);
  });

  it('takes at most 50 notes, and writes nothing when none fits', async () => {
    const { elysion, writeElements } = boardOf(FIELDS);
    const tooMany = { place: { id: 'f1' }, texts: Array.from({ length: 51 }, () => 'x') };
    expect((await add(elysion, tooMany)).isError).toBe(true);
    const { data } = await add(elysion, { place: { id: 'gone' }, texts: ['x'], color: 'blue' });
    expect(data).toMatchObject({ written: [], notWritten: [{ index: 0 }] });
    expect(writeElements).not.toHaveBeenCalled();
  });
});
