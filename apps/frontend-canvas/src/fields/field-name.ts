/**
 * The name of a field (#1379): an area or field of a workshop template, kept in `customData.elysionSlot`. Everything about
 * that key is here, values in and values out; nothing else reads or writes it.
 */

const KEY = 'elysionSlot';

export const MAX_NAME_LENGTH = 120;

/** What can be a field. A shape with its own text is one: the shape gets the name, not the text. */
const FIELD_TYPES: ReadonlySet<string> = new Set([
  'rectangle',
  'ellipse',
  'diamond',
  'frame',
  'text',
]);

type CustomData = Record<string, unknown> | undefined;

interface SceneElement {
  id: string;
  type: string;
  isDeleted?: boolean;
  containerId?: string | null;
  customData?: CustomData;
}

/** The one element the selection means, or `null` when it is none or several, or something that has no field name. */
export function fieldTarget<T extends SceneElement>(
  elements: readonly T[],
  selectedIds: Readonly<Record<string, boolean>>,
): T | null {
  const live = new Map(elements.filter((e) => !e.isDeleted).map((e) => [e.id, e]));
  const meant = new Set<T>();
  for (const [id, selected] of Object.entries(selectedIds)) {
    const element = selected ? live.get(id) : undefined;
    if (!element) continue;
    const container = element.containerId ? live.get(element.containerId) : undefined;
    meant.add(element.type === 'text' && container ? container : element);
  }
  const [only] = meant;
  return meant.size === 1 && only && FIELD_TYPES.has(only.type) ? only : null;
}

/** The name of an element; what is not a text (or an empty one) counts as no name. */
export function readName(element: { customData?: CustomData }): string | null {
  const name = element.customData?.[KEY];
  return typeof name === 'string' && name.trim() !== '' ? name : null;
}

export type CheckedName = { name: string } | { problem: 'empty' | 'long' };

/** What was typed, trimmed and otherwise as typed, or why it is no name. */
export function checkName(input: string): CheckedName {
  const name = input.trim();
  if (name === '') return { problem: 'empty' };
  // Characters, not UTF-16 units: an emoji is one.
  if (Array.from(name).length > MAX_NAME_LENGTH) return { problem: 'long' };
  return { name };
}

/** The custom data with the name; the same object when it already has exactly that one. */
export function withName(customData: CustomData, name: string): CustomData {
  return customData?.[KEY] === name ? customData : { ...customData, [KEY]: name };
}

/** The custom data without a name, `undefined` when nothing else is left; the same object when it had none. */
export function withoutName(customData: CustomData): CustomData {
  if (!customData || !(KEY in customData)) return customData;
  const rest = { ...customData };
  delete rest[KEY];
  return Object.keys(rest).length > 0 ? rest : undefined;
}

/** What two names are compared by: case and spaces around `/` make no difference. */
export const comparableName = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/\s*\/\s*/g, '/');

/** Whether another element on the board has this name, as `comparableName` compares. */
export function nameTaken(elements: readonly SceneElement[], ownId: string, name: string): boolean {
  const wanted = comparableName(name);
  if (wanted === '') return false;
  return elements.some((element) => {
    if (element.id === ownId || element.isDeleted) return false;
    const other = readName(element);
    return other !== null && comparableName(other) === wanted;
  });
}
