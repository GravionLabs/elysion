import { type MeaningRef, meaningKey } from './meaning.js';
import { nameKey } from './name-key.js';
import type { Area, Board, Field } from './read-board.js';

/** How a caller names a field or an area. */
export type PlaceRef = { id: string } | { name: string } | { meaning: MeaningRef };

/** Why something of a wish is not written. */
export type Refusal =
  /** No field (or area) has this id, name or meaning. */
  | 'not-found'
  /** More than one has this name or meaning: `candidates` are their ids. */
  | 'double'
  /** Named a second time in the same wish. */
  | 'repeated'
  | 'empty-text'
  /** Somebody locked the field or its text, so nobody could edit what is typed there. */
  | 'locked'
  /** An area, a picture or a line: nothing can be typed into it. */
  | 'not-typable'
  | 'has-content'
  /** More than one text is bound to the shape, and it is open which one to replace. */
  | 'several-texts'
  | 'too-long'
  | 'no-space';

export interface Refused {
  /** Its place in the list of the wish. */
  index: number;
  reason: Refusal;
  /** The ids to choose from for `double`, otherwise empty. */
  candidates: string[];
}

export interface FoundField {
  place: Field;
  areaId: string | null;
}
interface FoundPlace {
  place: Field | Area;
  areaId: string | null;
}

/** The place, or why there is none to take. */
export type Lookup<T> = { found: T } | Pick<Refused, 'reason' | 'candidates'>;

export const fieldsOf = (board: Board): FoundField[] => [
  ...board.areas.flatMap((area) => area.fields.map((place) => ({ place, areaId: area.id }))),
  ...board.outside.fields.map((place) => ({ place, areaId: null })),
];

/** The fields, and the areas that are no field themselves. */
export function placesOf(board: Board): FoundPlace[] {
  const fields = fieldsOf(board);
  const ids = new Set(fields.map(({ place }) => place.id));
  const areas = board.areas.filter(({ id }) => !ids.has(id));
  return [...fields, ...areas.map((place) => ({ place, areaId: place.id }))];
}

function keysOf(place: Field | Area): string[] {
  const keys = [`id ${place.id}`];
  if (place.name !== null) keys.push(`name ${nameKey(place.name)}`);
  if ('meaning' in place && place.meaning) keys.push(`meaning ${meaningKey(place.meaning)}`);
  return keys;
}

function keyOf(ref: PlaceRef): string {
  if ('id' in ref) return `id ${ref.id}`;
  return 'name' in ref ? `name ${nameKey(ref.name)}` : `meaning ${meaningKey(ref.meaning)}`;
}

/** Looks up places by id, name or meaning. */
export function finderOf<T extends FoundPlace>(places: readonly T[]): (ref: PlaceRef) => Lookup<T> {
  const byKey = new Map<string, T[]>();
  for (const found of places) {
    for (const key of keysOf(found.place)) {
      const same = byKey.get(key);
      if (same) same.push(found);
      else byKey.set(key, [found]);
    }
  }
  return (ref) => {
    const [first, ...others] = byKey.get(keyOf(ref)) ?? [];
    if (!first) return { reason: 'not-found', candidates: [] };
    return others.length === 0
      ? { found: first }
      : { reason: 'double', candidates: [first, ...others].map(({ place }) => place.id) };
  };
}
