import { describe, expect, it } from 'vitest';
import { orderKeyAbove } from './order-key.js';
import { type FillWish, planFill } from './plan-fill.js';
import { readBoard } from './read-board.js';
import { type Element, element, field, ids, templates, typed, written } from './testing/board.js';

const plan = (elements: Element[], ...wishes: FillWish[]) => planFill({ elements }, wishes, ids());
const named = (name: string, text: string, overwrite?: boolean): FillWish => ({
  field: { name },
  text,
  overwrite,
});
const NOTHING = { elements: [], written: [], unchanged: [] };
const refused = (reason: string, candidates: string[] = []) => ({
  ...NOTHING,
  refused: [{ index: 0, reason, candidates }],
});
const fieldsIn = (elements: Element[]) => {
  const board = readBoard({ elements });
  return [...board.areas, board.outside].flatMap((place) => place.fields);
};

describe('an empty field', () => {
  it('gets a text bound to it, and the shape only its new entry', () => {
    const arrow = { id: 'arrow', type: 'arrow' };
    const shape = field('who', {
      index: 'a1',
      angle: 0.5,
      frameId: 'frame',
      groupIds: ['group'],
      boundElements: [arrow],
    });
    const { elements, ...rest } = plan(
      [shape, field('other', { y: 500, index: 'a2' })],
      named('who', 'Ada'),
    );

    expect(rest).toEqual({
      written: [{ index: 0, id: 'who', name: 'who' }],
      unchanged: [],
      refused: [],
    });
    expect(elements).toEqual([
      { id: 'who', boundElements: [arrow, { type: 'text', id: 'new-1' }] },
      expect.objectContaining({
        id: 'new-1',
        type: 'text',
        text: 'Ada',
        originalText: 'Ada',
        containerId: 'who',
        frameId: 'frame',
        groupIds: ['group'],
        angle: 0.5,
        fontSize: 20,
        fontFamily: 2,
        textAlign: 'center',
        verticalAlign: 'middle',
        strokeColor: '#1a1c23',
        autoResize: true,
        index: 'a1V',
      }),
    ]);
  });

  it('is found by its id, its name however it is written, and its meaning', () => {
    const meaning = { kind: 'action', part: 'who', number: 1 };
    const board = [
      field('a'),
      field('b', { y: 500, customData: { elysionSlot: 'Actions / Who' } }),
      field('c', { y: 900, customData: { elysionMeaning: meaning } }),
    ];
    const { written: filled } = plan(
      board,
      { field: { id: 'a' }, text: 'x' },
      { field: { name: 'actions/who' }, text: 'x' },
      { field: { meaning }, text: 'x' },
    );
    expect(filled.map(({ index, id }) => [index, id])).toEqual([
      [0, 'a'],
      [1, 'b'],
      [2, 'c'],
    ]);
  });

  it('uses the empty text that somebody left in it', () => {
    const shape = field('who', { boundElements: [{ type: 'text', id: 'old' }] });
    const { elements } = plan([shape, typed('old', 'who', '')], named('who', 'Ada'));
    expect(elements).toEqual([expect.objectContaining({ id: 'old', text: 'Ada' })]);
  });

  it('loses the entry of a text that is gone, which the canvas would take for its text', () => {
    const shape = field('who', { boundElements: [{ type: 'text', id: 'gone' }] });
    const { elements } = plan([shape], named('who', 'Ada'));
    expect(elements[0]).toEqual({ id: 'who', boundElements: [{ type: 'text', id: 'new-1' }] });
  });

  it('with broken values gets a text that the API takes', () => {
    const shape = field('who', {
      angle: 'x',
      frameId: 7,
      groupIds: [1, 'g'],
      boundElements: [null],
    });
    expect(plan([shape], named('who', 'Ada')).elements).toEqual([
      { id: 'who', boundElements: [{ type: 'text', id: 'new-1' }] },
      expect.objectContaining({ angle: 0, frameId: null, groupIds: ['g'] }),
    ]);
  });
});

describe('a field with content', () => {
  const shape = field('who', { boundElements: [{ type: 'text', id: 'old' }] });
  const old = typed('old', 'who', 'Ada', { fontSize: 16, textAlign: 'left' });
  const note = [
    element('rectangle', 'note', { width: 80, height: 80 }),
    typed('note-text', 'note', 'Kim'),
  ];

  it.each([
    ['a typed text', [shape, old]],
    ['a note', [field('who'), ...note]],
  ])('is left as it is: %s', (_case, board) => {
    expect(plan(board, named('who', 'Grace'))).toEqual(refused('has-content'));
  });

  it('gets the new text with overwrite in the look of the old one, and no other element changes', () => {
    const { elements, written: filled } = plan([shape, old, ...note], named('who', 'Grace', true));
    expect(filled).toHaveLength(1);
    expect(elements).toEqual([
      expect.objectContaining({ id: 'old', text: 'Grace', fontSize: 16, textAlign: 'left' }),
    ]);
  });

  it('keeps the notes on it with overwrite', () => {
    const board = [field('who'), ...note];
    const { elements } = plan(board, named('who', 'Grace', true));
    expect(elements.map(({ id }) => id)).toEqual(['who', 'new-1']);
    const texts = fieldsIn(written(board, elements))[0].contents.map(({ text }) => text);
    expect(texts.toSorted()).toEqual(['Grace', 'Kim']);
  });

  it('is unchanged when it has this text already, also with overwrite', () => {
    for (const overwrite of [false, true]) {
      expect(plan([shape, old], named('who', ' Ada\r\n', overwrite))).toEqual({
        ...NOTHING,
        unchanged: [{ index: 0, id: 'who', name: 'who' }],
        refused: [],
      });
    }
  });

  it('is not guessed at when two texts are typed into it', () => {
    const board = [shape, old, typed('second', 'who', 'Kim')];
    expect(plan(board, named('who', 'Grace', true))).toEqual(refused('several-texts'));
  });
});

describe('a text element that is a field', () => {
  const goal = typed('goal', '', 'Goal?', { customData: { elysionSlot: 'goal' } });

  it('gets its own text replaced with overwrite only', () => {
    expect(plan([goal], named('goal', 'Ship it'))).toEqual(refused('has-content'));
    expect(plan([goal], named('goal', 'Ship it', true)).elements).toEqual([
      expect.objectContaining({ id: 'goal', text: 'Ship it' }),
    ]);
  });

  it('stays inside its shape when it is bound to one', () => {
    const shape = element('rectangle', 'card', { width: 100 });
    const { elements } = plan(
      [shape, { ...goal, containerId: 'card' }],
      named('goal', 'one two three', true),
    );
    expect(elements).toEqual([expect.objectContaining({ id: 'goal', text: 'one two\nthree' })]);
  });
});

describe('a refused field', () => {
  const twice = [
    field('a', { customData: { elysionSlot: 'Who' } }),
    field('b', { y: 500, customData: { elysionSlot: 'who' } }),
  ];

  it.each([
    ['nobody knows', 'not-found', [field('other')]],
    ['has a name that is there twice', 'double', twice, ['a', 'b']],
    ['is locked', 'locked', [field('who', { locked: true })]],
    [
      'has a locked text',
      'locked',
      [field('who'), typed('label', 'who', 'Name', { locked: true })],
    ],
    ['is an area', 'not-typable', [element('frame', 'f', { customData: { elysionSlot: 'who' } })]],
    ['is too small', 'too-long', [field('who', { width: 20, height: 20 })]],
  ])('%s', (_case, reason, board, candidates: string[] = []) => {
    expect(plan(board, named('who', 'Grace Hopper'))).toEqual(refused(reason, candidates));
  });

  it('has an empty text, also with overwrite: that would delete', () => {
    expect(plan([field('who')], named('who', ' \n', true))).toEqual(refused('empty-text'));
  });

  it('does not keep the others from being written, and is named with its place in the list', () => {
    const result = plan(
      [field('a'), field('b', { y: 500 })],
      named('gone', 'x'),
      named('a', 'x'),
      { field: { id: 'a' }, text: 'y' },
      named('b', 'x'),
    );
    expect(result.written.map(({ index }) => index)).toEqual([1, 3]);
    expect(result.refused.map(({ index, reason }) => [index, reason])).toEqual([
      [0, 'not-found'],
      [2, 'repeated'],
    ]);
  });
});

describe('the drawing order of a new text', () => {
  it.each([
    ['a1', undefined, 'a1V'],
    ['a1', 'a2', 'a1V'],
    ['a1', 'a1V', 'a1F'],
    ['a1', 'a11', 'a10V'],
    ['a1', 'a101', 'a100V'],
    ['a1', 'a1z', 'a1U'],
  ])('above %s and below %s is %s', (own, next, key) => {
    expect(orderKeyAbove(own, next)).toBe(key);
    expect(key > own && (next === undefined || key < next)).toBe(true);
  });

  it('is left to the server when the shape has none', () => {
    expect(orderKeyAbove(null, 'a2')).toBeNull();
    expect(plan([field('who')], named('who', 'Ada')).elements[1]).not.toHaveProperty('index');
  });
});

describe.each(templates)('the template %s', (_name, elements) => {
  const fields = fieldsIn(elements);
  const wishes = fields.map(({ id }, index) => ({ field: { id }, text: `Text ${index} für alle` }));
  const result = planFill({ elements }, wishes, ids());
  const after = written(elements, result.elements);

  it('takes a text in every field that is not locked', () => {
    const locked = new Set(elements.filter((each) => each['locked']).map(({ id }) => id));
    expect(result.refused.map(({ index, reason }) => [fields[index].id, reason])).toEqual(
      fields.filter(({ id }) => locked.has(id)).map(({ id }) => [id, 'locked']),
    );
    expect(result.written.length).toBeGreaterThan(0);
    const byId = new Map(fieldsIn(after).map((each) => [each.id, each]));
    for (const { index, id } of result.written) {
      expect(byId.get(id)?.contents.map(({ kind, text }) => [kind, text])).toEqual([
        ['typed', wishes[index].text],
      ]);
    }
  });

  it('changes nothing but the lists of the filled shapes, and nothing at all the second time', () => {
    const shapes = new Set(result.written.map(({ id }) => id));
    for (const before of elements) {
      const now = after.find(({ id }) => id === before.id);
      const expected = shapes.has(before.id)
        ? { ...before, boundElements: now?.['boundElements'] }
        : before;
      expect(now).toEqual(expected);
    }
    const again = planFill({ elements: after }, wishes, ids());
    expect(again.elements).toEqual([]);
    expect(again.unchanged).toEqual(result.written);
  });
});
