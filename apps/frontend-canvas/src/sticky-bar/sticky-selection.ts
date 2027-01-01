/**
 * What the bar of a selected sticky note (StickyBar.tsx) decides: whether the selection is notes only, which color and text
 * size they share, and where the bar goes. Pure: elements and the view come in, nothing of Excalidraw's API is used.
 */
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { HOVER_MARGIN, toScreen, type View } from '../connection-points';
import { sceneToStored } from '../sticky-dark';
import { STICKY_COLORS, borderColor, paperColor, type StickyColor } from '../sticky-note';

export interface Note {
  readonly element: ExcalidrawElement;
  readonly color: StickyColor;
}

/** The ids of the shapes that have a text bound to them, gathered once for any number of questions (a board is large). */
function containersOfText(elements: readonly ExcalidrawElement[]): Set<string> {
  const ids = new Set<string>();
  for (const element of elements) {
    if (element.type === 'text' && !element.isDeleted && element.containerId)
      ids.add(element.containerId);
  }
  return ids;
}

/**
 * The note color of an element, or `null` when it is not a sticky note. A note has no mark of its own: it is a rectangle
 * with a bound text whose background is the paper and whose border is the border of one note color (in the dark theme the
 * scene carries other colors, which are mapped back first). `withText` is what `containersOfText` found.
 */
function colorOf(element: ExcalidrawElement, withText: ReadonlySet<string>): StickyColor | null {
  if (element.isDeleted || element.type !== 'rectangle' || !withText.has(element.id)) return null;
  const background = sceneToStored(element.backgroundColor).toLowerCase();
  const stroke = sceneToStored(element.strokeColor).toLowerCase();
  return (
    STICKY_COLORS.find(
      (color) => paperColor(color) === background && borderColor(color) === stroke,
    ) ?? null
  );
}

export function noteColorOf(
  element: ExcalidrawElement,
  elements: readonly ExcalidrawElement[],
): StickyColor | null {
  return colorOf(element, containersOfText(elements));
}

/**
 * The selected notes, when the selection is notes and nothing else; otherwise `null`. While a text is edited the note it
 * is bound to counts as the selection (Excalidraw may not list it as selected then).
 */
export function selectedNotes(
  elements: readonly ExcalidrawElement[],
  selectedIds: Readonly<Record<string, boolean>>,
  editingContainerId?: string | null,
): Note[] | null {
  const ids = editingContainerId ? { [editingContainerId]: true } : selectedIds;
  if (!Object.values(ids).some(Boolean)) return null;
  const withText = containersOfText(elements);
  const notes: Note[] = [];
  for (const element of elements) {
    if (element.isDeleted || !ids[element.id]) continue;
    // The text of a selected shape belongs to it, it is no element of its own.
    if (element.type === 'text' && element.containerId && ids[element.containerId]) continue;
    const color = colorOf(element, withText);
    if (!color) return null;
    notes.push({ element, color });
  }
  return notes.length > 0 ? notes : null;
}

/** Names one selection of notes: another one starts with the bar again, also after "More options". */
export function selectionKey(notes: readonly Note[] | null): string | null {
  return notes
    ? notes
        .map((note) => note.element.id)
        .sort()
        .join(' ')
    : null;
}

/** The color all notes have, or `null` when they differ. */
export function sharedColor(notes: readonly Note[]): StickyColor | null {
  const [first] = notes;
  return first && notes.every((note) => note.color === first.color) ? first.color : null;
}

/** Excalidraw's four text sizes, as its panel offers them. */
export const TEXT_SIZES = [
  { name: 'S', fontSize: 16 },
  { name: 'M', fontSize: 20 },
  { name: 'L', fontSize: 28 },
  { name: 'XL', fontSize: 36 },
] as const;

export type TextSize = (typeof TEXT_SIZES)[number];

/** The size of the text all notes have, or `null` when they differ or it is none of the four. */
export function sharedTextSize(
  notes: readonly Note[],
  elements: readonly ExcalidrawElement[],
): TextSize | null {
  const ids = new Set(notes.map((note) => note.element.id));
  const sizes = new Set<number>();
  for (const element of elements) {
    if (element.type !== 'text' || element.isDeleted || !element.containerId) continue;
    if (ids.has(element.containerId)) sizes.add(element.fontSize);
  }
  if (sizes.size !== 1) return null;
  return TEXT_SIZES.find((size) => sizes.has(size.fontSize)) ?? null;
}

/** The size of the bar in screen pixels; `styles/sticky-bar.css` gives it exactly this one. */
export const BAR_SIZE = { width: 264, height: 72 } as const;
/** Above the selection the bar also stays clear of Excalidraw's rotation handle, which reaches higher than the points. */
export const GAP_ABOVE = 44;
/** Below it only the connection points are to be kept free. */
export const GAP_BELOW = HOVER_MARGIN;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The box around the elements, rotation included, in screen pixels of the canvas. */
function screenBox(elements: readonly ExcalidrawElement[], view: View): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const { x, y, width, height, angle } of elements) {
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const center = toScreen({ x: x + width / 2, y: y + height / 2 }, view);
    const halfWidth = ((width * cos + height * sin) / 2) * view.zoom;
    const halfHeight = ((width * sin + height * cos) / 2) * view.zoom;
    box.left = Math.min(box.left, center.x - halfWidth);
    box.top = Math.min(box.top, center.y - halfHeight);
    box.right = Math.max(box.right, center.x + halfWidth);
    box.bottom = Math.max(box.bottom, center.y + halfHeight);
  }
  return box;
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));

/**
 * The top left corner of the bar, in screen pixels of the canvas: centered above the selection, below it when there is no
 * room above, and always inside the canvas. A selection that leaves room on neither side (it fills the canvas) has the bar
 * inside it, under the top edge and away from the points there.
 */
export function barPosition(
  notes: readonly Note[],
  view: View,
  canvas: { width: number; height: number },
): { left: number; top: number } {
  const box = screenBox(
    notes.map((note) => note.element),
    view,
  );
  const maxTop = canvas.height - BAR_SIZE.height;
  const above = box.top - GAP_ABOVE - BAR_SIZE.height;
  const below = box.bottom + GAP_BELOW;
  let top = Math.max(box.top, 0) + GAP_BELOW;
  if (above >= 0 && above <= maxTop) top = above;
  else if (below >= 0 && below <= maxTop) top = below;
  return {
    left: clamp((box.left + box.right - BAR_SIZE.width) / 2, canvas.width - BAR_SIZE.width),
    top: clamp(top, maxTop),
  };
}
