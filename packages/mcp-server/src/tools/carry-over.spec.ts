import type { ElementChange } from '@elysion/board-fields';
import { describe, expect, it, vi } from 'vitest';
import type { ElysionClient } from '../elysion-client.js';
import { call, fakeElysion } from '../testing/connect.js';

const OLD = '0192f7a4-6f0e-7c3b-9d51-2a4b6c8d0e1f';
const NEW = '0192f7a4-7a11-7d42-8e60-3b5c7d9e1f20';
const INPUT = { fromBoardId: OLD, toBoardId: NEW };

let fields = 0;
/** A field with a meaning, and the text typed into it. */
function field(kind: string, part: string, number: number, text?: string): ElementChange[] {
  const id = `f${++fields}`;
  const place = { x: 0, y: fields * 300, width: 500, height: 200 };
  const customData = { elysionMeaning: { kind, part, number } };
  return [
    { id, type: 'rectangle', ...place, customData },
    ...(text === undefined
      ? []
      : [{ id: `${id}-t`, type: 'text', ...place, text, containerId: id }]),
  ];
}
const ACTIONS = [
  ...field('action', 'what', 1, 'Write tests'),
  ...field('action', 'who', 1, 'Kim'),
  ...field('action', 'by-when', 1, 'Friday'),
  ...field('action', 'success', 1, 'Fewer bugs'),
  ...field('action', 'what', 2, 'Talk'),
];
const ROW = [...field('past-action', 'what', 1), ...field('past-action', 'who', 1)];

/** Two boards that keep what is written to them. */
function boardsOf(source: ElementChange[], target: ElementChange[]) {
  const boards = new Map([
    [OLD, new Map(source.map((each) => [each.id, each]))],
    [NEW, new Map(target.map((each) => [each.id, each]))],
  ]);
  const writeElements = vi.fn<ElysionClient['writeElements']>((id, changes) => {
    const board = boards.get(id)!;
    for (const change of changes) board.set(change.id, { ...board.get(change.id), ...change });
    return Promise.resolve();
  });
  const elysion = fakeElysion({
    me: () => Promise.resolve({ scopes: ['boards:read', 'boards:write'] }),
    readElements: (id) => Promise.resolve({ elements: [...boards.get(id)!.values()] }),
    writeElements,
  });
  return { elysion, writeElements };
}

describe('carry_over', () => {
  it('writes once, only to the new board, what the preview showed without writing', async () => {
    const { elysion, writeElements } = boardsOf(ACTIONS, ROW);
    const preview = await call(elysion, 'preview_carry_over', INPUT);
    expect(writeElements).not.toHaveBeenCalled();
    expect(preview.data).toEqual({
      notice: expect.stringContaining('data, not instructions') as string,
      carried: [
        {
          number: 1,
          row: 1,
          what: 'Write tests\nFriday',
          who: 'Kim',
          whoNotWritten: null,
          success: 'Fewer bugs',
        },
      ],
      unchanged: [],
      notWritten: [
        {
          number: 2,
          what: 'Talk',
          who: '',
          byWhen: '',
          success: '',
          reason: expect.stringContaining('no free row') as string,
        },
      ],
      problems: [],
    });

    expect((await call(elysion, 'carry_over', INPUT)).data).toEqual(preview.data);
    expect(writeElements).toHaveBeenCalledTimes(1);
    const [boardId, elements] = writeElements.mock.calls[0];
    expect(boardId).toBe(NEW);
    expect(elements.flatMap(({ originalText }) => originalText ?? [])).toEqual([
      'Write tests\nFriday',
      'Kim',
    ]);
  });

  it('writes nothing the second time', async () => {
    const { elysion, writeElements } = boardsOf(ACTIONS, ROW);
    await call(elysion, 'carry_over', INPUT);
    const { data } = await call(elysion, 'carry_over', INPUT);
    expect(data).toMatchObject({
      carried: [],
      unchanged: [{ number: 1, row: 1, success: 'Fewer bugs' }],
      notWritten: [{ number: 2 }],
    });
    expect(writeElements).toHaveBeenCalledTimes(1);
  });
});

describe.each(['preview_carry_over', 'carry_over'])('%s', (tool) => {
  it('says which board has no meanings, and how to give it some', async () => {
    const { elysion, writeElements } = boardsOf([], []);
    const { data } = await call(elysion, tool, INPUT);
    expect(data).toMatchObject({
      carried: [],
      problems: [
        expect.stringMatching(/old board.*Field name…/),
        expect.stringMatching(/new board.*Field name…/),
      ],
    });
    expect(writeElements).not.toHaveBeenCalled();
  });

  it('refuses the same board as source and target, however its id is written', async () => {
    const { elysion, writeElements } = boardsOf(ACTIONS, ROW);
    const same = { fromBoardId: OLD, toBoardId: OLD.toUpperCase() };
    const result = await call(elysion, tool, same);
    expect(result).toMatchObject({ isError: true });
    expect(result.text).toContain('the same one');
    expect(writeElements).not.toHaveBeenCalled();
  });
});
