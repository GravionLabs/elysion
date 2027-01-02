/**
 * Which field names are drawn on the board, where, and which of them are doubles (#1380): from the elements, the view
 * and the zoom, no I/O. Lengths are screen pixels: the labels keep their size at every zoom.
 */

import { toScreen, type View } from '../connection-points';
import { comparableName, readName } from './field-name';

/** Keep these in step with `.elysion-field-label` in field.css. */
export const LABEL_HEIGHT = 20;
export const LABEL_MAX_WIDTH = 180;
const LABEL_PADDING = 14;
/** A generous width of a character of the label's 12 px font. */
const CHARACTER_WIDTH = 8;
/** The symbol and the word that mark a double. */
const DOUBLE_WIDTH = 72;

/** Below this zoom, or with more labels than `MAX_LABELS` in view, only labels that do not cover each other are drawn. */
export const THIN_BELOW_ZOOM = 0.3;
export const MAX_LABELS = 200;

interface NamedElement {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  isDeleted?: boolean;
  customData?: Record<string, unknown>;
}

export interface LabelView extends View {
  /** The size of the canvas. */
  width: number;
  height: number;
}

export interface FieldLabel {
  id: string;
  name: string;
  /** The element's top-left corner on the screen, turned with the element. */
  x: number;
  y: number;
  /** Whether the name is on the board more than once. */
  double: boolean;
  /** The widest the label is drawn: its estimated width when the labels are thinned, so that none covers another. */
  maxWidth: number;
}

function topLeftCorner(element: NamedElement) {
  const dx = -element.width / 2;
  const dy = -element.height / 2;
  const cos = Math.cos(element.angle);
  const sin = Math.sin(element.angle);
  return {
    x: element.x - dx + dx * cos - dy * sin,
    y: element.y - dy + dx * sin + dy * cos,
  };
}

const estimatedWidth = (name: string, double: boolean): number =>
  Math.min(
    LABEL_MAX_WIDTH,
    LABEL_PADDING + Array.from(name).length * CHARACTER_WIDTH + (double ? DOUBLE_WIDTH : 0),
  );

/** The labels that do not cover an earlier one of the list, at most `MAX_LABELS`. */
function apart(labels: readonly FieldLabel[]): Set<FieldLabel> {
  const chosen = new Set<FieldLabel>();
  // By cells as large as the widest label: one can only meet those of its own and the neighbouring cells.
  const cells = new Map<string, FieldLabel[]>();
  for (const label of labels) {
    if (chosen.size === MAX_LABELS) break;
    const column = Math.floor(label.x / LABEL_MAX_WIDTH);
    const row = Math.floor(label.y / LABEL_HEIGHT);
    let covers = false;
    for (let c = column - 1; c <= column + 1 && !covers; c++) {
      for (let r = row - 1; r <= row + 1 && !covers; r++) {
        covers = (cells.get(`${c},${r}`) ?? []).some(
          (other) =>
            label.x < other.x + other.maxWidth &&
            other.x < label.x + label.maxWidth &&
            Math.abs(label.y - other.y) < LABEL_HEIGHT,
        );
      }
    }
    if (covers) continue;
    chosen.add(label);
    const key = `${column},${row}`;
    const cell = cells.get(key);
    if (cell) cell.push(label);
    else cells.set(key, [label]);
  }
  return chosen;
}

/** The labels of the named elements whose label is in view, in the order of the elements. */
export function fieldLabels(elements: readonly NamedElement[], view: LabelView): FieldLabel[] {
  const named: { element: NamedElement; name: string; compared: string }[] = [];
  const uses = new Map<string, number>();
  for (const element of elements) {
    const name = element.isDeleted ? null : readName(element);
    if (name === null) continue;
    const compared = comparableName(name);
    uses.set(compared, (uses.get(compared) ?? 0) + 1);
    named.push({ element, name, compared });
  }
  const inView = named.flatMap(({ element, name, compared }) => {
    const at = toScreen(topLeftCorner(element), view);
    const double = (uses.get(compared) ?? 0) > 1;
    const maxWidth = estimatedWidth(name, double);
    const visible =
      at.x < view.width && at.y < view.height && at.x + maxWidth > 0 && at.y + LABEL_HEIGHT > 0;
    const label: FieldLabel = { id: element.id, name, x: at.x, y: at.y, double, maxWidth };
    return visible ? [{ label, area: Math.abs(element.width * element.height) }] : [];
  });
  if (view.zoom >= THIN_BELOW_ZOOM && inView.length <= MAX_LABELS) {
    return inView.map(({ label }) => ({ ...label, maxWidth: LABEL_MAX_WIDTH }));
  }
  // The larger areas first: they are the ones a person finds their way by.
  const chosen = apart([...inView].sort((a, b) => b.area - a.area).map(({ label }) => label));
  return inView.flatMap(({ label }) => (chosen.has(label) ? [label] : []));
}
