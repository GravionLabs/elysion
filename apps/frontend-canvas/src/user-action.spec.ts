import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { describe, expect, it } from 'vitest';
import { createConnector } from './connector';
import { STICKY_COLORS, createStickyNote } from './sticky-note';
import { sceneBefore, takeOver, textBefore, textEdited, userActions } from './user-action';

const VIEW = { scrollX: 0, scrollY: 0, zoom: 1 };
const noteAt = (x: number, text?: string) => [
  ...createStickyNote(STICKY_COLORS[0], { x, y: 0 }, text),
];
const shapeAt = (x: number) =>
  convertToExcalidrawElements([{ type: 'rectangle', x, y: 0, width: 50, height: 50 }])[0];
const shifted = (elements: ExcalidrawElement[], change: Partial<ExcalidrawElement>) =>
  elements.map((element) => ({ ...element, ...change }) as ExcalidrawElement);

/** Two shapes before, and the scene with a connector between them. */
function joined() {
  const shapes = [shapeAt(0), shapeAt(300)];
  const { arrow, updated } = createConnector(shapes, shapes[0].id, shapes[1].id);
  return { shapes, arrow, after: [...updated, arrow] };
}

describe('userActions', () => {
  const actions = (before: ExcalidrawElement[], after: ExcalidrawElement[], view = VIEW) =>
    userActions(sceneBefore(before, VIEW), after, view);

  it('is nothing when nothing changed, or only how an element looks', () => {
    const note = noteAt(0);
    expect(actions(note, note)).toEqual([]);
    expect(actions(note, shifted(note, { opacity: 50 }))).toEqual([]);
  });

  it('is note-added for a new sticky note, not for another shape', () => {
    expect(actions([], noteAt(0))).toEqual(['note-added']);
    expect(actions([], [shapeAt(0)])).toEqual([]);
  });

  it('is element-moved for a new place, not for a resize, a rotation or a deletion', () => {
    const shape = [shapeAt(0)];
    expect(actions(shape, shifted(shape, { x: 40 }))).toEqual(['element-moved']);
    expect(actions(shape, shifted(shape, { x: 40, width: 10 }))).toEqual([]);
    expect(actions(shape, shifted(shape, { x: 40, angle: 1 as never }))).toEqual([]);
    expect(actions(shape, shifted(shape, { x: 40, isDeleted: true }))).toEqual([]);
  });

  it('remembers the place although Excalidraw changes its elements in place', () => {
    const shape = shapeAt(0);
    const before = sceneBefore([shape], VIEW);
    Object.assign(shape, { y: 25 });
    expect(userActions(before, [shape], VIEW)).toEqual(['element-moved']);
  });

  it('does not take what only follows for a movement: the text of a shape, an arrow of a shape', () => {
    const [card, text] = noteAt(0);
    expect(actions([card, text], [card, ...shifted([text], { y: 5 })])).toEqual([]);
    const { after, arrow } = joined();
    const shapes = after.slice(0, 2);
    expect(actions(after, [...shapes, ...shifted([arrow], { y: 5 })])).toEqual([]);
  });

  it('is view-moved for another scroll or zoom', () => {
    expect(actions([], [], { ...VIEW, scrollX: 30 })).toEqual(['view-moved']);
    expect(actions([], [], { ...VIEW, scrollY: -30 })).toEqual(['view-moved']);
    expect(actions([], [], { ...VIEW, zoom: 1.1 })).toEqual(['view-moved']);
    expect(userActions(sceneBefore([], null), [], { ...VIEW, zoom: 2 })).toEqual([]);
  });

  it('is connected for an arrow that joins two elements, new or attached now', () => {
    const { shapes, arrow, after } = joined();
    const loose = { ...arrow, endBinding: null } as ExcalidrawElement;
    expect(actions(shapes, after)).toEqual(['connected']);
    expect(actions(shapes, [...shapes, loose])).toEqual([]);
    expect(actions([...shapes, loose], after)).toEqual(['connected']);
    expect(actions(after, after)).toEqual([]);
  });

  it('is an addition and a connection when a connector made its note, and neither for a copied pair', () => {
    const source = shapeAt(0);
    const note = noteAt(300);
    const { arrow, updated } = createConnector([source, ...note], source.id, note[0].id);
    expect(actions([source], [...updated, note[1], arrow])).toEqual(['note-added', 'connected']);
    const original = shapeAt(-500);
    expect(actions([original], [original, ...joined().after])).toEqual([]);
  });

  it('is not what somebody else changed meanwhile, but what this person did on top of it', () => {
    const [mine, theirs, gone] = [shapeAt(0), shapeAt(100), shapeAt(200)];
    const before = sceneBefore([mine, theirs, gone], VIEW);
    const remote = [
      ...shifted([theirs], { x: 150 }),
      ...shifted([gone], { isDeleted: true }),
      ...noteAt(600),
    ];
    takeOver(before, remote);
    expect(userActions(before, [mine, ...remote], VIEW)).toEqual([]);
    const after = [...shifted([mine], { x: 9 }), ...remote];
    expect(userActions(before, after, VIEW)).toEqual(['element-moved']);
  });
});

describe('textEdited', () => {
  const typed = (elements: ExcalidrawElement[], change: object) =>
    elements.map((element) => (element.type === 'text' ? { ...element, ...change } : element));
  const edited = (elements: ExcalidrawElement[], change: object) => {
    const text = elements.find((element) => element.type === 'text');
    if (text?.type !== 'text') throw new Error('no text');
    return textEdited(textBefore(text, elements), typed(elements, change));
  };

  it('is a changed or cleared text of a note, not the same one', () => {
    expect(edited(noteAt(0), { originalText: 'Idea' })).toBe(true);
    expect(edited(noteAt(0), { isDeleted: true })).toBe(true);
    expect(edited(noteAt(0, 'Idea'), { originalText: 'Idea' })).toBe(false);
  });

  it('is not the text of another shape or a text of its own', () => {
    const shape = convertToExcalidrawElements([
      { type: 'rectangle', x: 0, y: 0, label: { text: 'Box' } },
    ]);
    const text = convertToExcalidrawElements([{ type: 'text', x: 0, y: 0, text: 'Title' }]);
    expect(edited(shape, { originalText: 'Idea' })).toBe(false);
    expect(edited(text, { originalText: 'Idea' })).toBe(false);
  });
});
