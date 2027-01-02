import { describe, expect, it } from 'vitest';
import { readActions } from './actions.js';
import { readBoard } from './read-board.js';

let row = 0;
/** A field with a meaning and the texts typed into it, each field below the one before. */
const field = (kind: string, part: string, number: number, ...texts: string[]) => {
  row += 1;
  const id = `field-${row}`;
  const place = { x: 0, y: row * 200, width: 100, height: 100 };
  return [
    { id, type: 'rectangle', ...place, customData: { elysionMeaning: { kind, part, number } } },
    ...texts.map((text, index) => ({
      id: `${id}-${index}`,
      type: 'text',
      ...place,
      y: place.y + index * 20,
      height: 20,
      originalText: text,
    })),
  ];
};
const board = (...fields: object[][]) => readBoard({ elements: fields.flat() });

describe('readActions', () => {
  it('returns the actions by number with the text per part', () => {
    const read = board(
      field('action', 'what', 10, 'Later'),
      field('action', 'what', 2, 'Write tests', 'and run them'),
      field('action', 'who', 2, 'Kim'),
      field('action', 'by-when', 2),
      field('past-action', 'what', 1, 'Old'),
    );

    expect(readActions(read, 'action')).toEqual([
      {
        number: 2,
        parts: { what: 'Write tests\nand run them', who: 'Kim', 'by-when': '', success: '' },
      },
      { number: 10, parts: { what: 'Later', who: '', 'by-when': '', success: '' } },
    ]);
  });

  it('returns past actions with their own parts', () => {
    const read = board(
      field('past-action', 'status', 1, 'done'),
      field('past-action', 'effect', 1, 'Fewer bugs'),
      field('action', 'what', 1, 'New'),
    );

    expect(readActions(read, 'past-action')).toEqual([
      { number: 1, parts: { what: '', who: '', status: 'done', effect: 'Fewer bugs' } },
    ]);
  });

  it('leaves out an action without any text', () => {
    expect(readActions(board(field('action', 'what', 1)), 'action')).toEqual([]);
    expect(readActions(readBoard({}), 'action')).toEqual([]);
  });

  it('has the texts of both fields with the same meaning', () => {
    const read = board(field('action', 'who', 1, 'Kim'), field('action', 'who', 1, 'Sam'));

    expect(readActions(read, 'action')[0].parts.who).toBe('Kim\nSam');
  });
});
