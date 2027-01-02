import { describe, expect, it } from 'vitest';
import type { PlaceRef } from './find-place.js';
import { type Box, boxOf } from './geometry.js';
import { NOTE_COLORS, type NotesPlan, planNotes } from './plan-notes.js';
import { readBoard } from './read-board.js';
import type { ElementChange } from './scene.js';
import { type Element, element, field, ids, templates, typed, written } from './testing/board.js';

const plan = (elements: Element[], place: PlaceRef, ...texts: string[]) =>
  planNotes({ elements }, { place, texts, color: 'yellow' }, ids());
const many = (count: number) => Array.from({ length: count }, (_, index) => `Note ${index}`);
const notesOf = (elements: readonly ElementChange[]) =>
  elements.filter(({ type }) => type === 'rectangle');
const cornersOf = ({ elements }: NotesPlan) => notesOf(elements).map(({ x, y }) => [x, y]);
const frame = (id: string, width: number, height: number, more: object = {}) =>
  element('frame', id, { width, height, name: id, ...more });
const overlap = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

it('a note looks like one of the app, with its text bound and centered', () => {
  const {
    elements,
    written: added,
    refused,
  } = plan([frame('area', 300, 300)], { id: 'area' }, 'Ada');
  expect(refused).toEqual([]);
  expect(added).toEqual([{ index: 0, id: 'new-1' }]);
  const text = elements[1];
  expect(elements).toEqual([
    {
      id: 'new-1',
      type: 'rectangle',
      x: 10,
      y: 10,
      width: 200,
      height: 160,
      backgroundColor: '#f3d577',
      strokeColor: '#bb8f06',
      strokeWidth: 1,
      fillStyle: 'solid',
      roughness: 0,
      roundness: { type: 3 },
      frameId: 'area',
      boundElements: [{ type: 'text', id: 'new-2' }],
    },
    expect.objectContaining({
      id: 'new-2',
      type: 'text',
      text: 'Ada',
      containerId: 'new-1',
      frameId: 'area',
      fontSize: 20,
      fontFamily: 2,
      strokeColor: '#1a1c23',
      textAlign: 'center',
      verticalAlign: 'middle',
      y: 77.5,
    }),
  ]);
  expect(Number(text['x']) + Number(text['width']) / 2).toBeCloseTo(110);
});

it('a color has the paper and border of the notes in the templates', () => {
  const elements = templates.flatMap(([, each]) => each);
  const looks = new Set(
    elements.map((each) => JSON.stringify([each['backgroundColor'], each['strokeColor']])),
  );
  for (const color of NOTE_COLORS) {
    const wish = { place: { id: 'area' }, texts: ['x'], color };
    const [note] = planNotes({ elements: [frame('area', 300, 300)] }, wish, ids()).elements;
    expect(looks, color).toContain(JSON.stringify([note['backgroundColor'], note['strokeColor']]));
  }
});

describe('the places of notes', () => {
  it('are in rows beside and below each other, and what has no room is refused', () => {
    const result = plan([frame('area', 460, 400)], { name: 'Area' }, ...many(5));
    expect(cornersOf(result)).toEqual([
      [10, 10],
      [230, 10],
      [10, 190],
      [230, 190],
    ]);
    expect(result.refused).toEqual([{ index: 4, reason: 'no-space', candidates: [] }]);
  });

  it('go around labels, contents, stamps and fields', () => {
    const board = [
      frame('area', 1000, 400),
      typed('label', '', 'What?', { x: 20, y: 20, width: 300, height: 40, locked: true }),
      field('field', { x: 700, y: 0, width: 300, height: 400 }),
      element('arrow', 'arrow', {
        x: 400,
        y: 300,
        points: [
          [0, 0],
          [-100, -100],
        ],
      }),
    ];
    // Below the label, and right of the line, which begins at 400 and goes to the left.
    expect(cornersOf(plan(board, { id: 'area' }, ...many(3)))).toEqual([
      [340, 10],
      [10, 80],
      [420, 190],
    ]);
  });

  it('are on a card of the template or beside it, not across its edge', () => {
    const card = element('rectangle', 'card', { x: 100, width: 300, height: 400, locked: true });
    expect(cornersOf(plan([card, frame('area', 700, 200)], { id: 'area' }, ...many(3)))).toEqual([
      [420, 10],
      [120, 20],
    ]);
  });

  it('are inside a round, a slanted and a turned field', () => {
    const size = { width: 700, height: 700 };
    for (const shape of [
      { type: 'ellipse', ...size },
      { type: 'diamond', ...size },
      { ...size, angle: 0.6 },
    ]) {
      const { elements } = plan([field('field', shape)], { id: 'field' }, ...many(50));
      const after = readBoard({ elements: [field('field', shape), ...elements] });
      expect(notesOf(elements).length).toBeGreaterThan(0);
      expect(after.outside.contents).toEqual([]);
      for (const note of notesOf(elements)) {
        for (const x of [Number(note['x']), Number(note['x']) + 200]) {
          for (const y of [Number(note['y']), Number(note['y']) + 160]) {
            // A point as a text of no size: it is in the field only when the corner is.
            const corner = typed('corner', '', 'corner', { x, y, width: 0, height: 0 });
            const { fields } = readBoard({ elements: [field('field', shape), corner] }).outside;
            expect(fields[0].contents).toHaveLength(1);
          }
        }
      }
    }
  });

  it('are none under something large that lies on the field', () => {
    const size = { width: 400, height: 400 };
    const picture = element('image', 'picture', size);
    expect(plan([picture, field('field', size)], { id: 'field' }, 'x').written).toHaveLength(1);
    expect(plan([field('field', size), picture], { id: 'field' }, 'x').written).toEqual([]);
  });
});

describe('a refused note', () => {
  it('has a text that is empty or too long, and the others are written', () => {
    const { written: added, refused } = plan(
      [frame('area', 1000, 400)],
      { id: 'area' },
      ' ',
      'word '.repeat(200),
      'fits',
    );
    expect(added.map(({ index }) => index)).toEqual([2]);
    expect(refused.map(({ index, reason }) => [index, reason])).toEqual([
      [0, 'empty-text'],
      [1, 'too-long'],
    ]);
  });

  it('is for a place that is not there, there twice, or too small', () => {
    const board = [
      frame('a', 500, 500, { name: 'Ideas' }),
      field('b', { customData: { elysionSlot: 'ideas' } }),
    ];
    expect(plan(board, { name: 'gone' }, 'x').refused).toEqual([
      { index: 0, reason: 'not-found', candidates: [] },
    ]);
    expect(plan(board, { name: 'ideas' }, 'x', 'y')).toEqual({
      elements: [],
      written: [],
      refused: [0, 1].map((index) => ({ index, reason: 'double', candidates: ['b', 'a'] })),
    });
    expect(plan(board, { id: 'b' }, 'x').refused[0].reason).toBe('no-space');
  });
});

describe.each(templates)('in the template %s', (_name, elements) => {
  const before = readBoard({ elements });
  const byId = new Map(elements.map((each) => [each.id, each]));
  const targets = before.areas.flatMap((area) => [area, ...area.fields]);

  it('notes lie in their area or field, cover no text, field or other note, and are read there', () => {
    let notes = 0;
    for (const { id } of targets) {
      const { elements: added, written: placed } = plan(elements, { id }, ...many(50));
      notes += placed.length;
      const boxes = notesOf(added).map((note) => boxOf(note)!);
      const target = boxOf(byId.get(id)!)!;
      const inside = (box: Box) =>
        box.left >= target.left &&
        box.right <= target.right &&
        box.top >= target.top &&
        box.bottom <= target.bottom;
      expect(boxes.every(inside)).toBe(true);
      expect(
        boxes.some((box, index) => boxes.slice(index + 1).some((other) => overlap(box, other))),
      ).toBe(false);
      const covered = elements
        .filter((each) => each['type'] === 'text' || (each['customData'] && each.id !== id))
        .filter((each) => boxes.some((box) => overlap(box, boxOf(each)!)));
      expect(covered.map((each) => each.id)).toEqual([]);

      const after = readBoard({ elements: written(elements, added) });
      const place = after.areas
        .flatMap((area) => [area, ...area.fields])
        .find((each) => each.id === id)!;
      expect(place.contents).toHaveLength(placed.length);
    }
    expect(notes).toBeGreaterThan(50);
  });
});

it('a board of 20,000 elements is planned in less than two seconds', () => {
  const dots = Array.from({ length: 19_999 }, (_, index) =>
    element('ellipse', `dot-${index}`, {
      x: (index % 141) * 150 + index / 100,
      y: Math.floor(index / 141) * 150 + index / 99,
      width: 20,
      height: 20,
    }),
  );
  const board = [...dots, frame('area', 21_000, 21_000)];
  const start = performance.now();
  expect(plan(board, { id: 'area' }, 'x').written).toHaveLength(0);
  expect(performance.now() - start).toBeLessThan(2000);
});
