import { type MeaningKind, type MeaningPart, partsOf } from './meaning.js';
import type { Board } from './read-board.js';

export interface Action<K extends MeaningKind = MeaningKind> {
  number: number;
  /** The text of each part, one line per content; empty when nothing is written or no field has this part. */
  parts: Record<MeaningPart<K>, string>;
}

/**
 * The actions of a board by number, without those that have no text at all. When two fields have the same meaning, the
 * part has the texts of both.
 */
export function readActions<K extends MeaningKind>(board: Board, kind: K): Action<K>[] {
  const fields = [...board.areas, board.outside]
    .flatMap((place) => place.fields)
    .filter((field) => field.meaning?.kind === kind);
  const textOf = (number: number, part: MeaningPart) =>
    fields
      .filter(({ meaning }) => meaning?.number === number && meaning.part === part)
      .flatMap((field) => field.contents.map((content) => content.text))
      .join('\n');

  const numbers = new Set(fields.flatMap(({ meaning }) => (meaning ? [meaning.number] : [])));
  return [...numbers]
    .toSorted((a, b) => a - b)
    .map((number) => ({
      number,
      parts: Object.fromEntries(
        partsOf(kind).map((part) => [part, textOf(number, part)]),
      ) as Action<K>['parts'],
    }))
    .filter(({ parts }) => Object.values(parts).some((text) => text !== ''));
}
