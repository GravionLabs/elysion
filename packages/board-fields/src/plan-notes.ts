import { type PlaceRef, type Refused, fieldsOf, finderOf, placesOf } from './find-place.js';
import { type Edges, freePlaces, insideOf } from './free-places.js';
import { type Box, boxOf } from './geometry.js';
import { TEXT_COLOR } from './plan-fill.js';
import { readBoard } from './read-board.js';
import { type ElementChange, FRAMES, type RawElement, SHAPES, liveElements } from './scene.js';
import { type LaidText, TYPED, cleanText, layOutInShape } from './text-layout.js';

/**
 * Paper and border of the notes of the app (`apps/frontend-canvas/src/sticky-note.ts`, `paperColor` and `borderColor`), which
 * this package cannot import. The names are part of the input of a tool.
 */
const COLORS = {
  yellow: { backgroundColor: '#f3d577', strokeColor: '#bb8f06' },
  orange: { backgroundColor: '#fcb27f', strokeColor: '#c75c12' },
  red: { backgroundColor: '#f69898', strokeColor: '#bf3636' },
  pink: { backgroundColor: '#f59ac7', strokeColor: '#bd3a7a' },
  purple: { backgroundColor: '#bfa5fa', strokeColor: '#6f4ac5' },
  blue: { backgroundColor: '#93bafa', strokeColor: '#2f68c5' },
  teal: { backgroundColor: '#7ed8ce', strokeColor: '#109385' },
  green: { backgroundColor: '#85dfa6', strokeColor: '#1b9e4b' },
} as const;

export type NoteColor = keyof typeof COLORS;
export const NOTE_COLORS = Object.keys(COLORS) as NoteColor[];

const NOTE = { width: 200, height: 160 };
/** Between a note and the edge of its area. */
const MARGIN = 10;
/** Between a note and everything else. */
const GAP = 20;

export interface NotesWish {
  /** A field or an area. */
  place: PlaceRef;
  texts: readonly string[];
  color: NoteColor;
}

export interface NotesPlan {
  /** What to write, in one write. Empty when no note fits. */
  elements: ElementChange[];
  /** The id of each note and the index of its text in the wish. */
  written: { index: number; id: string }[];
  refused: Refused[];
}

/** The box around an element. The points of a line can lie on each side of its start. */
function extentOf(element: RawElement): Box | undefined {
  const { points, x, y } = element;
  if (!Array.isArray(points) || typeof x !== 'number' || typeof y !== 'number') {
    return boxOf(element);
  }
  let [left, right, top, bottom] = [0, 0, 0, 0];
  for (const point of points as unknown[]) {
    const [across, down]: unknown[] = Array.isArray(point) ? point : [];
    if (typeof across !== 'number' || typeof down !== 'number') continue;
    left = Math.min(left, across);
    right = Math.max(right, across);
    top = Math.min(top, down);
    bottom = Math.max(bottom, down);
  }
  return boxOf({
    ...element,
    x: x + left,
    y: y + top,
    width: right - left,
    height: bottom - top,
  });
}

const around = (outer: Edges, inner: Edges) =>
  outer.left <= inner.left &&
  outer.right >= inner.right &&
  outer.top <= inner.top &&
  outer.bottom >= inner.bottom;

/** What a note in `region` must not touch. */
function takenIn(
  region: Edges,
  target: RawElement,
  elements: readonly RawElement[],
  fields: ReadonlySet<string>,
): Edges[] {
  const ground = FRAMES.has(target['type']) ? elements.length : elements.indexOf(target);
  return elements.flatMap((element, order) => {
    const box = element === target ? undefined : extentOf(element);
    if (!box) return [];
    // What the area lies on: its background and the frame around it.
    if (around(box, region) && (order < ground || FRAMES.has(element['type']))) return [];
    const isCard =
      element['type'] === 'rectangle' &&
      element['locked'] === true &&
      !fields.has(element.id) &&
      box.width > NOTE.width &&
      box.height > NOTE.height;
    if (!isCard) return [box];
    // A card of the template is there to be written on: a note lies on it or beside it, but not across its edge.
    const { left, right, top, bottom } = box;
    return [
      { left, right: left, top, bottom },
      { left: right, right, top, bottom },
      { left, right, top, bottom: top },
      { left, right, top: bottom, bottom },
    ];
  });
}

function noteAt(
  { x, y }: { x: number; y: number },
  laid: LaidText,
  color: NoteColor,
  frameId: string | null,
  newId: () => string,
): [ElementChange, ElementChange] {
  const [id, textId] = [newId(), newId()];
  const common = { strokeWidth: 1, roughness: 0, frameId };
  return [
    {
      id,
      type: 'rectangle',
      x,
      y,
      ...NOTE,
      ...COLORS[color],
      ...common,
      fillStyle: 'solid',
      roundness: { type: 3 },
      boundElements: [{ type: 'text', id: textId }],
    },
    {
      id: textId,
      type: 'text',
      ...laid,
      x: x + laid.x,
      y: y + laid.y,
      ...common,
      strokeColor: TEXT_COLOR,
      containerId: id,
      autoResize: true,
    },
  ];
}

/**
 * Plans new notes in a field or an area, each in a free place: what does not fit is refused. `newId` gives an id for each
 * new element.
 */
export function planNotes(scene: unknown, wish: NotesWish, newId: () => string): NotesPlan {
  const plan: NotesPlan = { elements: [], written: [], refused: [] };
  const elements = liveElements(scene);
  const board = readBoard(scene);
  const lookup = finderOf(placesOf(board))(wish.place);
  if ('reason' in lookup) {
    const { reason, candidates } = lookup;
    plan.refused = wish.texts.map((_text, index) => ({ index, reason, candidates }));
    return plan;
  }

  // Each text laid out in a note whose corner is at 0, 0.
  const blank = boxOf({ id: '', type: 'rectangle', x: 0, y: 0, ...NOTE });
  const notes: { index: number; laid: LaidText }[] = [];
  for (const [index, raw] of wish.texts.entries()) {
    const text = cleanText(raw);
    const laid = text === '' || !blank ? null : layOutInShape(text, blank, TYPED);
    if (laid) notes.push({ index, laid });
    else {
      plan.refused.push({ index, reason: text === '' ? 'empty-text' : 'too-long', candidates: [] });
    }
  }

  const { place, areaId } = lookup.found;
  const target = elements.find(({ id }) => id === place.id);
  const box = target && boxOf(target);
  const holdsNotes = SHAPES.has(target?.['type']) || FRAMES.has(target?.['type']);
  let places: { x: number; y: number }[] = [];
  if (target && box && holdsNotes) {
    const inside = insideOf(box);
    const region = {
      left: inside.left + MARGIN,
      right: inside.right - MARGIN,
      top: inside.top + MARGIN,
      bottom: inside.bottom - MARGIN,
    };
    const fields = new Set(fieldsOf(board).map((field) => field.place.id));
    places = freePlaces(region, takenIn(region, target, elements, fields), NOTE, GAP, notes.length);
  }
  for (const [order, { index, laid }] of notes.entries()) {
    const free = places[order];
    if (!free) {
      plan.refused.push({ index, reason: 'no-space', candidates: [] });
      continue;
    }
    const [note, text] = noteAt(free, laid, wish.color, areaId, newId);
    plan.elements.push(note, text);
    plan.written.push({ index, id: note.id });
  }
  plan.refused.sort((a, b) => a.index - b.index);
  return plan;
}
