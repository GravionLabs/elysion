import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type Board, type Place, readBoard } from './read-board.js';

type Values = Record<string, unknown>;

const element = (type: string, id: string, x: number, y: number, more: Values = {}): Values => ({
  id,
  type,
  x,
  y,
  width: 100,
  height: 100,
  angle: 0,
  locked: false,
  ...more,
});
const frame = (id: string, x: number, y: number, more: Values = {}) =>
  element('frame', id, x, y, { width: 1000, height: 1000, name: id, ...more });
const field = (name: string, x: number, y: number, more: Values = {}) =>
  element('rectangle', name, x, y, {
    width: 400,
    height: 400,
    customData: { elysionSlot: name },
    ...more,
  });
const text = (id: string, x: number, y: number, more: Values = {}) =>
  element('text', id, x, y, { height: 20, text: id, originalText: id, ...more });
/** A note as the canvas stores it: a shape and the text bound to it. */
const note = (id: string, x: number, y: number, written = id, more: Values = {}) => [
  element('rectangle', id, x, y, more),
  text(`${id}-text`, x + 10, y + 40, {
    width: 80,
    containerId: id,
    text: written,
    originalText: written,
    ...more,
  }),
];
const stamp = (id: string, kind: unknown, x: number, y: number) =>
  text(id, x, y, { width: 20, text: '👍', originalText: '👍', customData: { elysionStamp: kind } });

const read = (...elements: unknown[]) => readBoard({ elements: elements.flat() });
const fieldsOf = (board: Board) => [...board.areas, board.outside].flatMap((place) => place.fields);
const fieldOf = (board: Board, id: string) => {
  const found = fieldsOf(board).find((candidate) => candidate.id === id);
  if (!found) throw new Error(`no field ${id}`);
  return found;
};
const textsOf = (place: Pick<Place, 'contents'> | undefined) =>
  place?.contents.map((content) => content.text);

const EMPTY = { contents: [], labels: [], stamps: {} };

describe('areas', () => {
  it('are the frames in reading order with their name', () => {
    const board = read(
      frame('below', 0, 1500),
      frame('right', 1500, -20),
      frame('left', 0, 0),
      frame('unnamed', 1500, 1500, { name: null }),
    );

    expect(board.areas.map(({ id, name }) => [id, name])).toEqual([
      ['left', 'left'],
      ['right', 'right'],
      ['below', 'below'],
      ['unnamed', null],
    ]);
  });

  it('have their fields and what lies in no field', () => {
    const board = read(
      frame('area', 0, 0),
      field('field', 0, 0),
      note('inside', 10, 10),
      note('beside', 600, 600),
      note('elsewhere', 5000, 0),
    );

    expect(board).toEqual({
      areas: [
        {
          id: 'area',
          name: 'area',
          fields: [
            {
              id: 'field',
              name: 'field',
              meaning: null,
              doubleName: false,
              doubleMeaning: false,
              contents: [{ id: 'inside', kind: 'note', text: 'inside' }],
              labels: [],
              stamps: {},
            },
          ],
          contents: [{ id: 'beside', kind: 'note', text: 'beside' }],
          labels: [],
          stamps: {},
        },
      ],
      outside: {
        ...EMPTY,
        fields: [],
        contents: [{ id: 'elsewhere', kind: 'note', text: 'elsewhere' }],
      },
    });
  });

  it('keep what the canvas assigned to them, also when it lies over the edge', () => {
    const board = read(frame('area', 0, 0), text('edge', 980, 0, { frameId: 'area' }));

    expect(textsOf(board.areas[0])).toEqual(['edge']);
  });

  it('can be a field too', () => {
    const board = read(
      frame('area', 0, 0, { customData: { elysionSlot: 'whole' } }),
      note('inside', 10, 10),
    );

    expect(board.areas[0].fields.map(({ id, name }) => [id, name])).toEqual([['area', 'whole']]);
    expect(textsOf(board.areas[0].fields[0])).toEqual(['inside']);
  });
});

describe('the contents of a field', () => {
  it('are the text typed into it, notes and texts, from top to bottom and left to right', () => {
    const board = read(
      field('field', 0, 0),
      note('bottom', 0, 290),
      note('right', 200, 5),
      text('left', 0, 10),
      text('typed', 100, 190, { containerId: 'field' }),
    );

    expect(fieldOf(board, 'field').contents).toEqual([
      { id: 'left', kind: 'text', text: 'left' },
      { id: 'right', kind: 'note', text: 'right' },
      { id: 'typed', kind: 'typed', text: 'typed' },
      { id: 'bottom', kind: 'note', text: 'bottom' },
    ]);
  });

  it('are what has its center in the field', () => {
    const board = read(field('field', 0, 0), note('in', 340, 0), note('out', 360, 0));

    expect(textsOf(fieldOf(board, 'field'))).toEqual(['in']);
    expect(textsOf(board.outside)).toEqual(['out']);
  });

  it('belong to the smallest of several fields', () => {
    const board = read(
      field('small', 0, 0, { width: 200, height: 200 }),
      field('large', 0, 0),
      note('both', 10, 10),
      note('one', 250, 250),
    );

    expect(textsOf(fieldOf(board, 'small'))).toEqual(['both']);
    expect(textsOf(fieldOf(board, 'large'))).toEqual(['one']);
  });

  it('belong to the field on top when several have the same size', () => {
    const board = read(
      field('below', 0, 0, { width: 200, height: 800 }),
      field('on top', 0, 0),
      note('both', 10, 10),
    );

    expect(textsOf(fieldOf(board, 'on top'))).toEqual(['both']);
    expect(textsOf(fieldOf(board, 'below'))).toEqual([]);
  });

  it('are found in every corner of a field, also left of and above the origin', () => {
    const board = read(
      field('field', -300, -300, { width: 900, height: 600 }),
      note('1', -340, -340),
      note('2', 540, -340),
      note('3', -340, 240),
      note('4', 540, 240),
      note('beside', 560, 240),
    );

    expect(textsOf(fieldOf(board, 'field'))).toEqual(['1', '2', '3', '4']);
    expect(textsOf(board.outside)).toEqual(['beside']);
  });

  it('are the own text of a text element with a name', () => {
    const board = read(text('goal', 0, 0, { customData: { elysionSlot: 'goal' } }));

    expect(fieldOf(board, 'goal').contents).toEqual([{ id: 'goal', kind: 'typed', text: 'goal' }]);
  });

  it('have no line breaks of the canvas, but those that were typed', () => {
    const board = read(
      text('broken', 0, 0, { text: 'one\ntwo\nthree', originalText: 'one two\nthree' }),
      text('old', 0, 100, { text: 'no original', originalText: undefined }),
    );

    expect(textsOf(board.outside)).toEqual(['one two\nthree', 'no original']);
  });

  it('follow a turned field and its shape', () => {
    const flat = { width: 400, height: 40 };
    const board = read(
      field('turned', 0, 180, { ...flat, angle: Math.PI / 2 }),
      text('above', 150, 20),
      text('beside', 0, 190),
      field('round', 1000, 0, { type: 'ellipse' }),
      text('middle', 1150, 190),
      text('corner', 960, 10),
      field('diamond', 2000, 0, { type: 'diamond' }),
      text('center', 2150, 190),
      text('side', 2030, 90),
    );

    expect(textsOf(fieldOf(board, 'turned'))).toEqual(['above']);
    expect(textsOf(fieldOf(board, 'round'))).toEqual(['middle']);
    expect(textsOf(fieldOf(board, 'diamond'))).toEqual(['center']);
  });

  it('are read from groups one by one', () => {
    const group = { groupIds: ['group'] };
    const board = read(
      field('field', 0, 0, group),
      note('first', 0, 0, 'first', group),
      note('second', 0, 200, 'second', group),
    );

    expect(textsOf(fieldOf(board, 'field'))).toEqual(['first', 'second']);
  });
});

describe('what is no content', () => {
  it('leaves out empty notes, empty texts and deleted elements', () => {
    const board = read(
      element('rectangle', 'pile-1', 0, 0),
      element('rectangle', 'pile-2', 5, 5),
      note('blank', 0, 0, ' \n'),
      text('empty', 0, 0, { text: '', originalText: '' }),
      text('deleted', 0, 0, { isDeleted: true }),
    );

    expect(board).toEqual({ areas: [], outside: { ...EMPTY, fields: [] } });
  });

  it('leaves out a pile of notes with the same text, but not the one dragged into a field', () => {
    const board = read(
      field('status', 1000, 0),
      note('pile-1', 0, 0, 'done'),
      note('pile-2', 4, 4, 'done'),
      note('pile-3', 4, 4, 'done'),
      note('other', 4, 4, 'open'),
      note('copy', 14, 14, 'done'),
      note('dragged', 1000, 0, 'done'),
    );

    expect(board.outside.contents.map(({ id }) => id)).toEqual(['other', 'copy']);
    expect(textsOf(fieldOf(board, 'status'))).toEqual(['done']);
  });

  it('keeps notes with the same text that lie on top of each other in a field', () => {
    const board = read(
      field('who', 0, 0),
      note('first', 100, 100, 'Kim'),
      note('second', 102, 102, 'Kim'),
    );

    expect(fieldOf(board, 'who').contents).toEqual([
      { id: 'first', kind: 'note', text: 'Kim' },
      { id: 'second', kind: 'note', text: 'Kim' },
    ]);
  });

  it('returns locked texts as labels', () => {
    const locked = { locked: true };
    const board = read(
      field('field', 0, 0, locked),
      text('What?', 0, 0, locked),
      note('Heading', 0, 100, 'Heading', locked),
      text('typed', 0, 250, { containerId: 'field' }),
      text('Outside', 5000, 0, locked),
    );

    const { labels, contents } = fieldOf(board, 'field');
    expect(labels).toEqual([
      { id: 'What?', text: 'What?' },
      { id: 'Heading', text: 'Heading' },
    ]);
    expect(contents.map(({ id }) => id)).toEqual(['typed']);
    expect(board.outside.labels).toEqual([{ id: 'Outside', text: 'Outside' }]);
  });

  it('returns a heading of a template as a label until somebody writes over it', () => {
    const board = read(note('first', 0, 0, 'Topic 1'), note('second', 0, 200, 'Topic 2: builds'));

    expect(board.outside.labels).toEqual([{ id: 'first', text: 'Topic 1' }]);
    expect(textsOf(board.outside)).toEqual(['Topic 2: builds']);
  });

  it('counts stamps by kind in their field and outside of it', () => {
    const board = read(
      field('field', 0, 0),
      stamp('a', 'ThumbsUp', 0, 0),
      stamp('b', 'ThumbsUp', 50, 0),
      stamp('c', 'Heart', 90, 0),
      stamp('d', 'Heart', 900, 0),
    );

    expect(fieldOf(board, 'field')).toMatchObject({
      contents: [],
      stamps: { ThumbsUp: 2, Heart: 1 },
    });
    expect(board.outside).toMatchObject({ contents: [], stamps: { Heart: 1 } });
  });
});

describe('names and meanings', () => {
  const meaning = (kind: unknown, part: unknown, number: unknown) => ({
    customData: { elysionMeaning: { kind, part, number } },
  });

  it('make an element a field, each alone or both', () => {
    const who = { kind: 'action', part: 'who', number: 1 };
    const board = read(
      field('name', 0, 0),
      field('meaning', 0, 500, { customData: { elysionMeaning: who } }),
      field('both', 0, 1000, { customData: { elysionSlot: 'x', elysionMeaning: who } }),
      field('none', 0, 1500, { customData: { other: 1 } }),
    );

    expect(fieldsOf(board).map((found) => [found.id, found.name, found.meaning])).toEqual([
      ['name', 'name', null],
      ['meaning', null, who],
      ['both', 'x', who],
    ]);
  });

  it.each([
    ['an unknown kind', meaning('risk', 'what', 1)],
    ['a part of another kind', meaning('action', 'status', 1)],
    ['a number that is too small', meaning('action', 'who', 0)],
    ['a number that is too large', meaning('action', 'who', 101)],
    ['a broken number', meaning('action', 'who', 1.5)],
    ['a number as a text', meaning('action', 'who', '1')],
    ['no object', { customData: { elysionMeaning: 'action' } }],
    ['a name that is no text', { customData: { elysionSlot: 7 } }],
    ['a blank name', { customData: { elysionSlot: ' ' } }],
    ['broken custom data', { customData: 'x' }],
  ])('are not there with %s', (_case, more) => {
    expect(fieldsOf(read(field('field', 0, 0, more)))).toEqual([]);
  });

  it('are marked when two fields have the same', () => {
    const board = read(
      field('a', 0, 0, { customData: { elysionSlot: 'Actions / Who' } }),
      field('b', 500, 0, { customData: { elysionSlot: 'actions/who' } }),
      field('c', 0, 500, meaning('action', 'who', 1)),
      field('d', 500, 500, meaning('action', 'who', 1)),
      field('e', 0, 1000, meaning('action', 'who', 2)),
      field('f', 500, 1000, meaning('past-action', 'who', 1)),
    );

    expect(
      fieldsOf(board).map((found) => [found.id, found.doubleName, found.doubleMeaning]),
    ).toEqual([
      ['a', true, false],
      ['b', true, false],
      ['c', false, true],
      ['d', false, true],
      ['e', false, false],
      ['f', false, false],
    ]);
  });

  it('are the same name without regard to case and blanks around a slash, not inside a part', () => {
    const board = read(
      field('a', 0, 0, { customData: { elysionSlot: 'Actions / Who' } }),
      field('b', 500, 0, { customData: { elysionSlot: ' Actions /Who ' } }),
      field('c', 0, 500, { customData: { elysionSlot: 'Next  steps / Who' } }),
      field('d', 500, 500, { customData: { elysionSlot: 'next  steps/who' } }),
      field('e', 0, 1000, { customData: { elysionSlot: 'Next steps/Who' } }),
    );

    expect(fieldsOf(board).map((found) => [found.id, found.doubleName])).toEqual([
      ['a', true],
      ['b', true],
      ['c', true],
      ['d', true],
      ['e', false],
    ]);
  });

  it('are compared in time that grows with their length', { timeout: 1000 }, () => {
    const name = `a${' '.repeat(100_000)}b`;

    const board = read(field('long', 0, 0, { customData: { elysionSlot: name } }));

    expect(fieldsOf(board).map((found) => [found.name, found.doubleName])).toEqual([[name, false]]);
  });
});

describe('missing and wrong values', () => {
  it.each([undefined, null, 'scene', {}, { elements: null }, { elements: {} }, { elements: [] }])(
    'an empty result for %j',
    (scene) => {
      expect(readBoard(scene)).toEqual({ areas: [], outside: { ...EMPTY, fields: [] } });
    },
  );

  it('reads the rest of the board', () => {
    const board = read(
      null,
      'element',
      { type: 'text', text: 'without an id' },
      { id: 'only-an-id' },
      frame('area', Number.NaN, 0),
      field('field', 0, 0, { angle: 'x', locked: 'x', boundElements: 7 }),
      field('no-size', 0, 0, { width: null, height: undefined }),
      text('lost', 0, 0, { x: '0', frameId: 'area' }),
      text('no-container', 0, 0, { containerId: 'gone', frameId: 'gone' }),
      text('wrong-text', 0, 0, { text: 7, originalText: {} }),
      stamp('wrong-stamp', 7, 100, 100),
    );

    expect(textsOf(board.areas[0])).toEqual(['lost']);
    expect(board.outside.fields.map(({ id }) => id).toSorted()).toEqual(['field', 'no-size']);
    expect(textsOf(fieldOf(board, 'field'))).toEqual(['no-container', '👍']);
  });
});

describe('the workshop templates', () => {
  const folder = new URL(
    '../../../apps/business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/',
    import.meta.url,
  );
  const template = (language: string, file: string) =>
    readBoard(JSON.parse(readFileSync(new URL(`${language}/${file}`, folder), 'utf8')));
  const files = readdirSync(new URL('en/', folder));

  it('are eight in each language', () => {
    expect(files).toHaveLength(8);
    expect(readdirSync(new URL('de/', folder))).toEqual(files);
  });

  it.each(files)('%s: the same areas and names in both languages and no contents', (file) => {
    const [english, german] = ['en', 'de'].map((language) => template(language, file));
    const names = (board: Board) =>
      board.areas.map((area) => [area.id, area.fields.map(({ id, name }) => [id, name])]);

    expect(names(german)).toEqual(names(english));
    for (const board of [english, german]) {
      const places = [board.outside, ...board.areas, ...fieldsOf(board)];
      expect(places.flatMap((place) => place.contents)).toEqual([]);
      expect(fieldsOf(board).filter((found) => found.doubleName)).toEqual([]);
      expect(board.outside.fields).toEqual([]);
    }
  });

  it.each(files)('%s: the same meanings in both languages, none twice', (file) => {
    const [english, german] = ['en', 'de'].map((language) =>
      fieldsOf(template(language, file)).flatMap(({ id, meaning }) =>
        meaning ? [[id, `${meaning.kind} ${meaning.number} ${meaning.part}`]] : [],
      ),
    );

    expect(german).toEqual(english);
    expect(new Set(english.map(([, meaning]) => meaning)).size).toBe(english.length);
  });

  it.each([
    ['big-retro.excalidraw', 3, 5],
    ['sailboat-retro.excalidraw', 3, 0],
    ['postmortem.excalidraw', 3, 0],
    ['story-mapping.excalidraw', 3, 0],
    ['project-kickoff.excalidraw', 3, 0],
  ])('%s: has %i actions and %i past actions with all their parts', (file, actions, past) => {
    const fields = fieldsOf(template('en', file));
    const count = (kind: string) => fields.filter(({ meaning }) => meaning?.kind === kind).length;

    expect(count('action')).toBe(actions * 4);
    expect(count('past-action')).toBe(past * 4);
  });

  it('have the areas and fields that the big retrospective shows', () => {
    const board = template('en', 'big-retro.excalidraw');

    expect(board.areas.map(({ name }) => name)).toEqual([
      '1 Welcome',
      '2 How are we today?',
      '3 What did we agree on?',
      '4 Collect',
      '5 Group and prioritize',
      '6 Dig deeper',
      '7 Actions',
      '8 ROTI: Was it worth it?',
    ]);
    expect(fieldsOf(board)).toHaveLength(77);
    expect(board.areas[3].fields.map(({ name }) => name)).toEqual([
      'collect/what-went-well',
      'collect/what-did-not-go-well',
      'collect/what-can-we-do-better',
    ]);
  });
});

describe('a large board', () => {
  // Every note lies in no field: the worst case for a search that goes through all fields.
  it('of 20,000 elements is read in less than a second', () => {
    const grid = (index: number, left: number) =>
      [left + (index % 100) * 150, Math.floor(index / 100) * 150] as const;
    const elements = [
      ...Array.from({ length: 6000 }, (_, index) =>
        field(`field-${index}`, ...grid(index, 0), { width: 120, height: 120 }),
      ),
      ...Array.from({ length: 7000 }, (_, index) =>
        note(`note-${index}`, ...grid(index, 50_000), 'the same text'),
      ).flat(),
    ];
    expect(elements).toHaveLength(20_000);

    const start = performance.now();
    const board = readBoard({ elements });
    const duration = performance.now() - start;

    expect(board.outside.contents).toHaveLength(7000);
    expect(duration).toBeLessThan(1000);
  });
});
