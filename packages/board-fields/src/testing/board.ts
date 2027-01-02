import { readFileSync, readdirSync } from 'node:fs';
import type { ElementChange } from '../scene.js';

export type Values = Record<string, unknown>;
export type Element = Values & { id: string };

export const element = (type: string, id: string, more: Values = {}): Element => ({
  id,
  type,
  x: 0,
  y: 0,
  width: 200,
  height: 100,
  angle: 0,
  locked: false,
  ...more,
});
export const field = (name: string, more: Values = {}) =>
  element('rectangle', name, { customData: { elysionSlot: name }, ...more });
/** A text typed into the shape `containerId`. */
export const typed = (id: string, containerId: string, text: string, more: Values = {}) =>
  element('text', id, {
    width: 50,
    height: 25,
    text,
    originalText: text,
    fontSize: 20,
    textAlign: 'center',
    verticalAlign: 'middle',
    containerId,
    ...more,
  });

/** Gives `new-1`, `new-2` and so on. */
export const ids = () => {
  let last = 0;
  return () => `new-${++last}`;
};

/** The elements after the write, as `PATCH` merges them: a known id gets the values, a new one goes on top. */
export function written(
  elements: readonly Element[],
  changes: readonly ElementChange[],
): Element[] {
  const merged = new Map(elements.map((each) => [each.id, each]));
  for (const change of changes) merged.set(change.id, { ...merged.get(change.id), ...change });
  return [...merged.values()];
}

const FOLDER = new URL(
  '../../../../apps/business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/',
  import.meta.url,
);
/** The elements of every workshop template, by language and file. */
export const templates = ['en', 'de'].flatMap((language) =>
  readdirSync(new URL(`${language}/`, FOLDER)).map((file) => {
    const text = readFileSync(new URL(`${language}/${file}`, FOLDER), 'utf8');
    return [`${language}/${file}`, (JSON.parse(text) as { elements: Element[] }).elements] as const;
  }),
);
