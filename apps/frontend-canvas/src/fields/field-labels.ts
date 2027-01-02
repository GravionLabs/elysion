/**
 * Which field labels are drawn on the board, where, and which of them are doubles (#1380, #1381): from the elements, the
 * view and the zoom, no I/O. Lengths are screen pixels: the labels keep their size at every zoom.
 */

import { toScreen, type View } from '../connection-points';
import { meaningKey, meaningText, readMeaning, type MeaningWords } from './field-meaning';
import { comparableName, readName } from './field-name';

/** Keep these in step with `.elysion-field-label` in field.css. */
export const LABEL_HEIGHT = 20;
export const LABEL_MAX_WIDTH = 180;
/** Wider with a meaning, so that "Frühere Maßnahme 100: Wirkung" and the mark of a double fit. */
export const MEANING_LABEL_MAX_WIDTH = 280;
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
  /** The meaning, the name, or both. */
  text: string;
  /** The element's top-left corner on the screen, turned with the element. */
  x: number;
  y: number;
  /** Whether the name or the meaning is on the board more than once. */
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

const estimatedWidth = (text: string, double: boolean, widest: number): number =>
  Math.min(
    widest,
    LABEL_PADDING + Array.from(text).length * CHARACTER_WIDTH + (double ? DOUBLE_WIDTH : 0),
  );

/** The labels that do not cover an earlier one of the list, at most `MAX_LABELS`. */
function apart(labels: readonly FieldLabel[]): Set<FieldLabel> {
  const chosen = new Set<FieldLabel>();
  // By cells as large as the widest label: one can only meet those of its own and the neighbouring cells.
  const cells = new Map<string, FieldLabel[]>();
  for (const label of labels) {
    if (chosen.size === MAX_LABELS) break;
    const column = Math.floor(label.x / MEANING_LABEL_MAX_WIDTH);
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

/** The labels of the elements with a name or a meaning whose label is in view, in the order of the elements. */
export function fieldLabels(
  elements: readonly NamedElement[],
  view: LabelView,
  words: MeaningWords,
): FieldLabel[] {
  const fields: { element: NamedElement; text: string; keys: string[]; widest: number }[] = [];
  const uses = new Map<string, number>();
  for (const element of elements) {
    if (element.isDeleted) continue;
    const name = readName(element);
    const meaning = readMeaning(element);
    if (name === null && meaning === null) continue;
    // A name and a meaning are never the double of each other: each has its own key.
    const keys = [
      ...(name === null ? [] : [`name:${comparableName(name)}`]),
      ...(meaning === null ? [] : [`meaning:${meaningKey(meaning)}`]),
    ];
    for (const key of keys) uses.set(key, (uses.get(key) ?? 0) + 1);
    // The meaning first: a long name is what gets cut.
    const text = [meaning && meaningText(meaning, words), name].filter(Boolean).join(' · ');
    const widest = meaning ? MEANING_LABEL_MAX_WIDTH : LABEL_MAX_WIDTH;
    fields.push({ element, text, keys, widest });
  }
  const inView = fields.flatMap(({ element, text, keys, widest }) => {
    const at = toScreen(topLeftCorner(element), view);
    const double = keys.some((key) => (uses.get(key) ?? 0) > 1);
    const maxWidth = estimatedWidth(text, double, widest);
    const visible =
      at.x < view.width && at.y < view.height && at.x + maxWidth > 0 && at.y + LABEL_HEIGHT > 0;
    const label: FieldLabel = { id: element.id, text, x: at.x, y: at.y, double, maxWidth };
    return visible ? [{ label, widest, area: Math.abs(element.width * element.height) }] : [];
  });
  if (view.zoom >= THIN_BELOW_ZOOM && inView.length <= MAX_LABELS) {
    return inView.map(({ label, widest }) => ({ ...label, maxWidth: widest }));
  }
  // The larger areas first: they are the ones a person finds their way by.
  const chosen = apart([...inView].sort((a, b) => b.area - a.area).map(({ label }) => label));
  return inView.flatMap(({ label }) => (chosen.has(label) ? [label] : []));
}
