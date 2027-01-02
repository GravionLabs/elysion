import { describe, expect, it } from 'vitest';
import { readActions } from './actions.js';
import { planCarryOver } from './plan-carry-over.js';
import { planFill } from './plan-fill.js';
import { readBoard } from './read-board.js';
import {
  type Element,
  type Values,
  element,
  ids,
  templates,
  typed,
  written,
} from './testing/board.js';

type Parts = Record<string, string>;

const field = (kind: string, part: string, number: number, more: Values = {}) =>
  element('rectangle', `${kind}-${part}-${number}`, {
    x: ['what', 'who', 'by-when', 'success', 'status', 'effect'].indexOf(part) * 1000,
    y: number * 300 + (kind === 'action' ? 50_000 : 0),
    width: 500,
    height: 200,
    customData: { elysionMeaning: { kind, part, number } },
    ...more,
  });
/** An action of the old board: a field for each part, with its text. */
const action = (number: number, parts: Parts) =>
  Object.entries(parts).flatMap(([part, text]) => {
    const shape = field('action', part, number);
    return [shape, typed(`${shape.id}-text`, shape.id, text, { x: shape['x'], y: shape['y'] })];
  });
/** A free row of the new board. */
const row = (number: number, what: Values = {}, who: Values = {}) => [
  field('past-action', 'what', number, what),
  field('past-action', 'who', number, who),
  field('past-action', 'status', number),
  field('past-action', 'effect', number),
];

/** The elements with the texts typed in, by meaning. */
function filled(elements: Element[], kind: string, texts: Record<number, Parts>): Element[] {
  const wishes = Object.entries(texts).flatMap(([number, parts]) =>
    Object.entries(parts).map(([part, text]) => ({
      field: { meaning: { kind, part, number: Number(number) } },
      text,
    })),
  );
  const newId = ids();
  const plan = planFill({ elements }, wishes, () => `${kind}-${newId()}`);
  expect(plan.refused).toEqual([]);
  return written(elements, plan.elements);
}

function carry(source: Element[], target: Element[]) {
  const plan = planCarryOver({ elements: source }, { elements: target });
  const newId = ids();
  const fill = planFill({ elements: target }, plan.wishes, () => `carried-${newId()}`);
  expect(fill.refused).toEqual([]);
  const after = written(target, fill.elements);
  const rows = readActions(readBoard({ elements: after }), 'past-action').map(
    ({ number, parts }) => [number, parts.what, parts.who, parts.status, parts.effect],
  );
  return { plan, after, rows };
}
/** Carries over, and checks that a second call changes nothing. */
function carryTwice(source: Element[], target: Element[]) {
  const first = carry(source, target);
  const second = carry(source, first.after);
  expect(second.plan.wishes).toEqual([]);
  expect(second.after).toEqual(first.after);
  return first;
}
const leftOf = ({ plan }: ReturnType<typeof carry>) =>
  plan.left.map(({ action: { number }, reason }) => [number, reason]);

describe('the templates', () => {
  const elementsOf = (name: string) =>
    templates.find(([file]) => file === `${name}.excalidraw`)![1];
  const sources = ['en', 'de'].flatMap((from) =>
    ['big-retro', 'sailboat-retro', 'postmortem'].flatMap((name) =>
      ['en', 'de'].map((to) => [`${from}/${name}`, `${to}/big-retro`]),
    ),
  );

  it.each(sources)('from %s to %s: in order, What to What and Who to Who', (from, to) => {
    const source = filled(elementsOf(from), 'action', {
      1: { what: 'Write tests', who: 'Kim', 'by-when': 'Friday', success: 'Fewer bugs' },
      3: { what: 'Übergabe klären', who: 'Ada' },
    });
    const { plan, rows } = carryTwice(source, elementsOf(to));

    expect(rows).toEqual([
      [1, 'Write tests\nFriday', 'Kim', '', ''],
      [2, 'Übergabe klären', 'Ada', '', ''],
    ]);
    expect(plan.carried.map(({ action: old, row: number }) => [old.number, number])).toEqual([
      [1, 1],
      [3, 2],
    ]);
    expect(plan.carried[0].action.parts.success).toBe('Fewer bugs');
    expect(plan).toMatchObject({ present: [], left: [], withoutMeaning: [] });
  });
});

describe('the rows of the new board', () => {
  it('with any content stay as they are, and the next free one is taken', () => {
    const target = filled([...row(1), ...row(2), ...row(3), ...row(4)], 'past-action', {
      1: { what: 'Old' },
      2: { status: 'done' },
      3: { who: 'Sam' },
    });
    expect(carryTwice(action(1, { what: 'New', who: 'Kim' }), target).rows).toEqual([
      [1, 'Old', '', '', ''],
      [2, '', '', 'done', ''],
      [3, '', 'Sam', '', ''],
      [4, 'New', 'Kim', '', ''],
    ]);
  });

  it('are not enough: the rest is reported', () => {
    const source = [1, 2, 3].flatMap((number) => action(number, { what: `Action ${number}` }));
    const result = carryTwice(source, row(1));
    expect(result.rows).toEqual([[1, 'Action 1', '', '', '']]);
    expect(leftOf(result)).toEqual([
      [2, 'no-free-row'],
      [3, 'no-free-row'],
    ]);
  });

  it('that nobody can type into, or that are there twice, are passed over', () => {
    const copy = row(2).map((each) => ({ ...each, id: `${each.id}-copy`, y: 20_000 }));
    const source = action(1, { what: 'New' });
    const unusable = [...row(1, { locked: true }), ...row(2), ...copy];
    expect(carryTwice(source, [...unusable, ...row(3)]).rows).toEqual([[3, 'New', '', '', '']]);
    expect(leftOf(carryTwice(source, unusable))).toEqual([[1, 'locked']]);
    expect(leftOf(carryTwice(source, [...row(2), ...copy]))).toEqual([[1, 'double']]);
  });

  it('that are too small for a text stay free for the next action', () => {
    const small = { width: 60, height: 40 };
    const source = [...action(1, { what: 'Much too long '.repeat(9), who: 'Kim' })];
    const result = carryTwice([...source, ...action(2, { what: 'Ok' })], row(1, small));
    expect(result.rows).toEqual([[1, 'Ok', '', '', '']]);
    expect(leftOf(result)).toEqual([[1, 'too-long']]);
  });

  it('get What also when Who cannot be written, which is reported', () => {
    const source = action(1, { what: 'New', who: 'Kim' });
    const locked = carryTwice(source, row(1, {}, { locked: true }));
    expect(locked.rows).toEqual([[1, 'New', '', '', '']]);
    expect(locked.plan.carried).toMatchObject([{ whoRefusal: 'locked' }]);
    const without = carryTwice(source, [field('past-action', 'what', 1)]);
    expect(without.plan.carried).toMatchObject([{ whoRefusal: 'not-found' }]);
  });
});

describe('an action', () => {
  it('without a text in What is left out, and reported when another part has one', () => {
    const source = [
      ...action(1, { what: ' ', who: '' }),
      ...action(2, { what: '', who: 'Kim' }),
      ...action(3, { what: 'New' }),
    ];
    const result = carryTwice(source, [...row(1), ...row(2)]);
    expect(result.rows).toEqual([[1, 'New', '', '', '']]);
    expect(leftOf(result)).toEqual([[2, 'no-what']]);
  });

  it('that is there with the same What is not written again, with or without by when', () => {
    const source = [
      ...action(1, { what: 'Write tests', who: 'Kim', 'by-when': 'Friday' }),
      ...action(2, { what: 'Talk', 'by-when': 'Monday' }),
      ...action(3, { what: 'New' }),
    ];
    const target = filled([...row(1), ...row(2), ...row(3)], 'past-action', {
      1: { what: 'Talk', status: 'open' },
      2: { what: 'Write tests\nFriday' },
    });
    const { plan, rows } = carryTwice(source, target);
    expect(plan.present.map(({ action: old, row: number }) => [old.number, number])).toEqual([
      [1, 2],
      [2, 1],
    ]);
    expect(rows[2]).toEqual([3, 'New', '', '', '']);
  });

  it('that two people have is written for both', () => {
    const source = [
      ...action(1, { what: 'Write tests', who: 'Kim' }),
      ...action(2, { what: 'Write tests', who: 'Sam' }),
    ];
    expect(carryTwice(source, [...row(1), ...row(2), ...row(3)]).rows).toEqual([
      [1, 'Write tests', 'Kim', '', ''],
      [2, 'Write tests', 'Sam', '', ''],
    ]);
  });

  it('with several notes on a field has a line for each', () => {
    const notes = ['Write tests', 'Run them'].flatMap((text, index) => {
      const y = 50_300 + index * 90;
      return [
        element('rectangle', `note-${index}`, { y, width: 80, height: 80 }),
        typed(`note-${index}-text`, `note-${index}`, text, { y }),
      ];
    });
    const source = [field('action', 'what', 1), ...notes];
    expect(carryTwice(source, row(1)).rows).toEqual([[1, 'Write tests\nRun them', '', '', '']]);
  });
});

describe('a board without meanings', () => {
  const named = element('rectangle', 'a', { customData: { elysionSlot: 'actions/action-1/what' } });

  it('is named, and nothing is guessed from the names', () => {
    const source = [named, typed('t', 'a', 'Write tests')];
    expect(carry(source, row(1)).plan).toMatchObject({ wishes: [], withoutMeaning: ['source'] });

    const result = carry(action(1, { what: 'New' }), [named]);
    expect(result.plan).toMatchObject({ wishes: [], withoutMeaning: ['target'] });
    expect(leftOf(result)).toEqual([[1, 'no-free-row']]);
    expect(carry([named], [named]).plan.withoutMeaning).toEqual(['source', 'target']);
  });

  it('is not one with fields that are still empty', () => {
    expect(carry([field('action', 'what', 1)], row(1)).plan.withoutMeaning).toEqual([]);
  });
});
