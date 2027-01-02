import { type FoundField, type PlaceRef, type Refused, fieldsOf, finderOf } from './find-place.js';
import { boxOf } from './geometry.js';
import { orderKeyAbove } from './order-key.js';
import { readBoard } from './read-board.js';
import {
  type ElementChange,
  type RawElement,
  SHAPES,
  frameIdOf,
  isRecord,
  liveElements,
  writtenText,
} from './scene.js';
import {
  type LaidText,
  TYPED,
  cleanText,
  layOutAlone,
  layOutInShape,
  styleOf,
} from './text-layout.js';

/** The color of texts in the app. */
export const TEXT_COLOR = '#1a1c23';

export interface FillWish {
  field: PlaceRef;
  text: string;
  /** Replaces the text typed into the field. Notes that lie on it stay in any case. */
  overwrite?: boolean | undefined;
}

export interface FilledField {
  /** Its place in the list of the wish. */
  index: number;
  id: string;
  name: string | null;
}

export interface FillPlan {
  /** What to write, in one write. Empty when nothing changes. */
  elements: ElementChange[];
  written: FilledField[];
  /** These have exactly this text already. */
  unchanged: FilledField[];
  refused: Refused[];
}

/** The texts typed into an element: its own one, or those bound to it. */
function typedTexts(element: RawElement, elements: readonly RawElement[]): RawElement[] {
  if (element['type'] === 'text') return [element];
  return elements.filter((text) => text['type'] === 'text' && text['containerId'] === element.id);
}

/**
 * The list of what is bound to a shape, with its text. Excalidraw takes the first text in it, so a text that is gone or belongs
 * to another shape does not stay before it; arrows and everything else do.
 */
function boundWith(shape: RawElement, textId: string, byId: ReadonlyMap<string, RawElement>) {
  const bound: unknown = shape['boundElements'];
  const entries = Array.isArray(bound)
    ? bound.filter((entry) => isRecord(entry) && typeof entry['id'] === 'string')
    : [];
  const kept = entries.filter(
    ({ id, type }) => type !== 'text' || byId.get(id)?.['containerId'] === shape.id,
  );
  return kept.some(({ id }) => id === textId) && kept.length === entries.length
    ? undefined
    : [...kept.filter(({ id }) => id !== textId), { type: 'text', id: textId }];
}

function newText(
  shape: RawElement,
  laid: LaidText,
  id: string,
  index: string | null,
): ElementChange {
  const groupIds: unknown = shape['groupIds'];
  const { angle } = shape;
  return {
    id,
    type: 'text',
    ...laid,
    angle: typeof angle === 'number' && Number.isFinite(angle) ? angle : 0,
    strokeColor: TEXT_COLOR,
    strokeWidth: 1,
    roughness: 0,
    groupIds: Array.isArray(groupIds) ? groupIds.filter((group) => typeof group === 'string') : [],
    frameId: frameIdOf(shape),
    containerId: shape.id,
    autoResize: true,
    // Right above its shape, so that a note on the field stays above the text. Without an index it is on top of the board.
    ...(index !== null && { index }),
  };
}

/**
 * Plans to type texts into fields: which elements to write, and what is not written and why. A field with content is left
 * alone without `overwrite`. `newId` gives an id for each new element.
 */
export function planFill(
  scene: unknown,
  wishes: readonly FillWish[],
  newId: () => string,
): FillPlan {
  const elements = liveElements(scene);
  const byId = new Map(elements.map((element) => [element.id, element]));
  const order = elements
    .map((element) => element['index'])
    .filter((index) => typeof index === 'string')
    // By code unit, as Excalidraw compares them.
    .toSorted((a, b) => (a < b ? -1 : Number(a > b)));
  const find = finderOf(fieldsOf(readBoard(scene)));
  const plan: FillPlan = { elements: [], written: [], unchanged: [], refused: [] };
  const named = new Set<string>();

  const changesFor = (
    { place }: FoundField,
    text: string,
    overwrite: boolean,
  ): ElementChange[] | 'unchanged' | Refused['reason'] => {
    const element = byId.get(place.id);
    if (!element) return 'not-found';
    const texts = typedTexts(element, elements);
    const [old] = texts;
    if (old && texts.length === 1 && cleanText(writtenText(old)) === text) return 'unchanged';
    if (old !== element && !SHAPES.has(element['type'])) return 'not-typable';
    if (element['locked'] === true || texts.some((typed) => typed['locked'] === true)) {
      return 'locked';
    }
    if (place.contents.length > 0 && !overwrite) return 'has-content';
    if (texts.length > 1) return 'several-texts';
    if (old === element) {
      const container = byId.get(String(element['containerId']));
      const shape = container && SHAPES.has(container['type']) ? boxOf(container) : undefined;
      const frame = byId.get(frameIdOf(element) ?? '');
      const laid = shape
        ? layOutInShape(text, shape, styleOf(element))
        : layOutAlone(text, element, frame && boxOf(frame));
      return laid ? [{ id: element.id, ...laid }] : 'too-long';
    }
    const box = boxOf(element);
    const laid = box && layOutInShape(text, box, old ? styleOf(old) : TYPED);
    if (!laid) return 'too-long';
    const own = element['index'];
    const next = typeof own === 'string' ? order.find((index) => index > own) : undefined;
    const typed = old
      ? { id: old.id, ...laid }
      : newText(element, laid, newId(), orderKeyAbove(own, next));
    const boundElements = boundWith(element, typed.id, byId);
    return [...(boundElements ? [{ id: element.id, boundElements }] : []), typed];
  };

  for (const [index, { field, text: raw, overwrite = false }] of wishes.entries()) {
    const refuse = (reason: Refused['reason'], candidates: string[] = []) =>
      plan.refused.push({ index, reason, candidates });
    const lookup = find(field);
    if ('reason' in lookup) {
      refuse(lookup.reason, lookup.candidates);
      continue;
    }
    const { id, name } = lookup.found.place;
    const text = cleanText(raw);
    if (named.has(id)) {
      refuse('repeated');
      continue;
    }
    named.add(id);
    if (text === '') {
      refuse('empty-text');
      continue;
    }
    const changes = changesFor(lookup.found, text, overwrite);
    if (changes === 'unchanged') plan.unchanged.push({ index, id, name });
    else if (typeof changes === 'string') refuse(changes);
    else {
      plan.elements.push(...changes);
      plan.written.push({ index, id, name });
    }
  }
  return plan;
}
