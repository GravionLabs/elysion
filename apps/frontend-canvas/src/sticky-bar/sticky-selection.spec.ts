import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { describe, expect, it } from 'vitest';
import { storedToScene } from '../sticky-dark';
import {
  STICKY_COLORS,
  borderColor,
  createStickyNote,
  paperColor,
  type StickyColor,
} from '../sticky-note';
import {
  BAR_SIZE,
  TEXT_SIZES,
  GAP_ABOVE,
  GAP_BELOW,
  barPosition,
  noteColorOf,
  selectedNotes,
  selectionKey,
  sharedColor,
  sharedTextSize,
} from './sticky-selection';

const [yellow, orange] = STICKY_COLORS;
const note = (color: StickyColor = yellow, x = 400, y = 300) => createStickyNote(color, { x, y });
const select = (...elements: ExcalidrawElement[]) =>
  Object.fromEntries(elements.map((element) => [element.id, true]));
const dark = (element: ExcalidrawElement) => ({
  ...element,
  backgroundColor: storedToScene(element.backgroundColor),
  strokeColor: storedToScene(element.strokeColor),
});

describe('what is a sticky note', () => {
  it('knows every note color, as stored and as the dark theme draws it', () => {
    for (const color of STICKY_COLORS) {
      const [card, text] = note(color);
      expect(noteColorOf(card, [card, text])).toBe(color);
      expect(noteColorOf(dark(card), [card, text])).toBe(color);
    }
  });

  it('is none without its text, in other colors, or when it is not a rectangle', () => {
    const [card, text] = note();
    const not = (change: object) => noteColorOf({ ...card, ...change }, [card, text]);
    expect(noteColorOf(card, [card])).toBeNull();
    expect(noteColorOf(card, [card, { ...text, isDeleted: true }])).toBeNull();
    expect(not({ backgroundColor: 'transparent' })).toBeNull();
    expect(not({ strokeColor: '#1a1c23' })).toBeNull();
    // Paper of one color with the border of another is no note.
    expect(not({ strokeColor: borderColor(orange) })).toBeNull();
    expect(not({ type: 'ellipse' })).toBeNull();
    expect(not({ backgroundColor: paperColor(yellow).toUpperCase() })).toBe(yellow);
  });
});

describe('the selection of notes', () => {
  it('is the selected notes when nothing else is selected', () => {
    const [a, aText] = note();
    const [b, bText] = note(orange);
    const elements = [a, aText, b, bText];
    expect(selectedNotes(elements, select(a, b))?.map((n) => n.element.id)).toEqual([a.id, b.id]);
    // The text of a selected note does not count as another element.
    expect(selectedNotes(elements, select(a, aText))).toHaveLength(1);
    expect(selectedNotes(elements, {})).toBeNull();
    expect(selectedNotes(elements, { gone: true })).toBeNull();
  });

  it('is none when any other element is selected with them', () => {
    const [a, aText] = note();
    const shape = { ...a, id: 'shape', backgroundColor: 'transparent' };
    const elements = [a, aText, shape];
    expect(selectedNotes(elements, select(a, shape))).toBeNull();
    expect(selectedNotes(elements, select(shape))).toBeNull();
  });

  it('is the note whose text is edited', () => {
    const [a, aText] = note();
    expect(selectedNotes([a, aText], {}, a.id)).toHaveLength(1);
  });

  it('names a selection whatever its order', () => {
    const [a, aText] = note();
    const [b, bText] = note(orange);
    const both = selectedNotes([a, aText, b, bText], select(a, b))!;
    expect(selectionKey(both)).toBe(selectionKey([...both].reverse()));
    expect(selectionKey(null)).toBeNull();
  });

  it('shares a color only when all notes have it', () => {
    const [a, aText] = note();
    const [b, bText] = note();
    const [c, cText] = note(orange);
    const elements = [a, aText, b, bText, c, cText];
    expect(sharedColor(selectedNotes(elements, select(a, b))!)).toBe(yellow);
    expect(sharedColor(selectedNotes(elements, select(a, c))!)).toBeNull();
  });
});

describe('the text size of the selection', () => {
  const sized = (fontSize: number) => {
    const [card, text] = note();
    return [card, { ...text, fontSize }] as const;
  };

  it('is S, M, L or XL of Excalidraw when all notes have it', () => {
    for (const size of TEXT_SIZES) {
      const [a, aText] = sized(size.fontSize);
      const [b, bText] = sized(size.fontSize);
      const elements = [a, aText, b, bText];
      expect(sharedTextSize(selectedNotes(elements, select(a, b))!, elements)).toBe(size);
    }
    expect(TEXT_SIZES.map((size) => [size.name, size.fontSize])).toEqual([
      ['S', 16],
      ['M', 20],
      ['L', 28],
      ['XL', 36],
    ]);
  });

  it('is none when the notes differ or have a size of their own', () => {
    const [a, aText] = sized(16);
    const [b, bText] = sized(28);
    const [c, cText] = sized(22);
    const elements = [a, aText, b, bText, c, cText];
    expect(sharedTextSize(selectedNotes(elements, select(a, b))!, elements)).toBeNull();
    expect(sharedTextSize(selectedNotes(elements, select(c))!, elements)).toBeNull();
  });

  it('counts only the selected notes', () => {
    const [a, aText] = sized(16);
    const [b, bText] = sized(28);
    const elements = [a, aText, b, bText];
    expect(sharedTextSize(selectedNotes(elements, select(a))!, elements)?.name).toBe('S');
  });
});

describe('the place of the bar', () => {
  const canvas = { width: 1000, height: 700 };
  const view = { scrollX: 0, scrollY: 0, zoom: 1 };
  const place = (x: number, y: number, size: object = {}, at = view) => {
    const [card] = note(yellow, x, y);
    return barPosition([{ element: { ...card, ...size }, color: yellow }], at, canvas);
  };

  it('is centered above the selection', () => {
    // The note is 200 by 160 around (400, 300).
    expect(place(400, 300)).toEqual({
      left: 400 - BAR_SIZE.width / 2,
      top: 220 - GAP_ABOVE - BAR_SIZE.height,
    });
  });

  it('follows zoom and scroll', () => {
    expect(place(400, 300, {}, { scrollX: -100, scrollY: 50, zoom: 2 })).toEqual({
      left: 600 - BAR_SIZE.width / 2,
      top: 540 - GAP_ABOVE - BAR_SIZE.height,
    });
  });

  it('goes below the selection when there is no room above', () => {
    expect(place(400, 100).top).toBe(180 + GAP_BELOW);
  });

  it('goes inside a selection that leaves room on neither side', () => {
    expect(place(400, 350, { y: 10, height: 680 }).top).toBe(10 + GAP_BELOW);
  });

  it('stays inside the canvas, also for a selection outside of it', () => {
    expect(place(0, 300).left).toBe(0);
    expect(place(1000, 300).left).toBe(canvas.width - BAR_SIZE.width);
    expect(place(400, -2000).top).toBeGreaterThanOrEqual(0);
    expect(place(400, 3000).top).toBe(canvas.height - BAR_SIZE.height);
  });

  it('counts the rotation of a note', () => {
    // Turned by a quarter the note is 160 wide and 200 high.
    expect(place(400, 300, { angle: Math.PI / 2 }).top).toBeCloseTo(
      200 - GAP_ABOVE - BAR_SIZE.height,
    );
  });
});
