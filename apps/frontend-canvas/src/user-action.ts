/**
 * What a person did on the canvas, decided from the scene before and after one action (docs/specs/frontend.md, "What the
 * person did"). Pure: states come in, kinds come out. When an action begins and ends, and which changes are not this
 * person's, is the business of `UserActionWatch` (user-action-watch.ts).
 */
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { noteColorOf } from './sticky-bar/sticky-selection';

export type UserActionKind =
  | 'note-added'
  | 'text-edited'
  | 'element-moved'
  | 'view-moved'
  | 'connected';

export interface ActionView {
  readonly scrollX: number;
  readonly scrollY: number;
  readonly zoom: number;
}

/** What is remembered of an element: copied, because Excalidraw changes its elements in place. */
interface Place {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly angle: number;
  readonly joins: string | null;
}

export interface SceneBefore {
  readonly places: Map<string, Place>;
  /** `null` when the view is not this person's doing, whatever it becomes. */
  view: ActionView | null;
}

/** Differences below these are rounding, not a movement. */
const MIN_MOVE = 0.01;
const MIN_SCROLL = 0.5;
const MIN_ZOOM = 0.001;

interface Ends {
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
}

/** The ids of the two different elements an arrow joins, or `null`. */
function endsOf(element: ExcalidrawElement): [string, string] | null {
  if (element.type !== 'arrow') return null;
  const { startBinding, endBinding } = element as Ends;
  if (!startBinding || !endBinding || startBinding.elementId === endBinding.elementId) return null;
  return [startBinding.elementId, endBinding.elementId];
}

const placeOf = (element: ExcalidrawElement): Place => ({
  x: element.x,
  y: element.y,
  width: element.width,
  height: element.height,
  angle: element.angle,
  joins: endsOf(element)?.join(' ') ?? null,
});

export function sceneBefore(
  elements: readonly ExcalidrawElement[],
  view: ActionView | null,
): SceneBefore {
  const before: SceneBefore = { places: new Map(), view };
  takeOver(before, elements);
  return before;
}

/** Makes the present state of these elements part of the state before: what somebody else changed is no action. */
export function takeOver(before: SceneBefore, elements: readonly ExcalidrawElement[]): void {
  for (const element of elements) {
    if (element.isDeleted) before.places.delete(element.id);
    else before.places.set(element.id, placeOf(element));
  }
}

/** Something that only follows the element it is attached to: a bound text, an arrow with a bound end. */
function follows(element: ExcalidrawElement): boolean {
  if (element.type === 'text') return element.containerId !== null;
  const { startBinding, endBinding } = element as Ends;
  return Boolean(startBinding || endBinding);
}

const differs = (a: number, b: number, tolerance: number) => Math.abs(a - b) > tolerance;

/** A new place with the same size and angle; anything else is a resize or a rotation. */
const moved = (element: ExcalidrawElement, before: Place) =>
  (differs(element.x, before.x, MIN_MOVE) || differs(element.y, before.y, MIN_MOVE)) &&
  !differs(element.width, before.width, MIN_MOVE) &&
  !differs(element.height, before.height, MIN_MOVE) &&
  !differs(element.angle, before.angle, MIN_MOVE);

const viewMoved = (before: ActionView, view: ActionView) =>
  differs(view.scrollX, before.scrollX, MIN_SCROLL) ||
  differs(view.scrollY, before.scrollY, MIN_SCROLL) ||
  differs(view.zoom, before.zoom, MIN_ZOOM);

/** What one action was, each kind at most once: a connector dragged to an empty place adds a note and connects it. */
export function userActions(
  before: SceneBefore,
  elements: readonly ExcalidrawElement[],
  view: ActionView,
): UserActionKind[] {
  let added = false;
  let noteAdded = false;
  let elementMoved = false;
  let connected = false;
  for (const element of elements) {
    if (element.isDeleted) continue;
    const place = before.places.get(element.id);
    if (!place) {
      added = true;
      noteAdded ||= element.type === 'rectangle' && noteColorOf(element, elements) !== null;
    } else if (!elementMoved && !follows(element)) {
      elementMoved = moved(element, place);
    }
    const ends = endsOf(element);
    if (!ends || connected) continue;
    // A copy of two connected elements with their arrow connects nothing: a new arrow has an end that was there.
    connected = place ? place.joins !== ends.join(' ') : ends.some((id) => before.places.has(id));
  }
  const kinds: UserActionKind[] = [];
  if (noteAdded) kinds.push('note-added');
  // A copy made by dragging (Alt) is an addition, not a movement.
  if (elementMoved && !added) kinds.push('element-moved');
  if (connected) kinds.push('connected');
  if (before.view && viewMoved(before.view, view)) kinds.push('view-moved');
  return kinds;
}

/** A text when its editing began. */
export interface TextBefore {
  readonly id: string;
  readonly text: string;
  readonly onNote: boolean;
}

function isOnNote(containerId: string | null, elements: readonly ExcalidrawElement[]): boolean {
  const container = containerId && elements.find((element) => element.id === containerId);
  return Boolean(container) && noteColorOf(container as ExcalidrawElement, elements) !== null;
}

export function textBefore(
  text: { id: string; originalText: string; containerId: string | null },
  elements: readonly ExcalidrawElement[],
): TextBefore {
  return {
    id: text.id,
    text: text.originalText,
    onNote: isOnNote(text.containerId, elements),
  };
}

/** Whether the editing that ended changed the text of a note. `elements` has the deleted ones: a cleared text is one. */
export function textEdited(before: TextBefore, elements: readonly ExcalidrawElement[]): boolean {
  const element = elements.find((candidate) => candidate.id === before.id);
  if (element?.type !== 'text') return false;
  if ((element.isDeleted ? '' : element.originalText) === before.text) return false;
  // Without its text a note is a plain rectangle, so what it was counts too.
  return before.onNote || isOnNote(element.containerId, elements);
}
