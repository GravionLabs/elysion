/**
 * The meaning of a field (#1381), for programs that read a board: kept in `customData.elysionMeaning`, the same in every
 * language. Everything about that key is here, values in and values out; nothing else in the canvas reads or writes it.
 * Other programs read the values (ADR 0037): kinds and parts may be added, but never renamed.
 */

const KEY = 'elysionMeaning';

export const MEANING_PARTS = {
  action: ['what', 'who', 'by-when', 'success'],
  'past-action': ['what', 'who', 'status', 'effect'],
} as const;

export type MeaningKind = keyof typeof MEANING_PARTS;
export type MeaningPart = (typeof MEANING_PARTS)[MeaningKind][number];

export const MEANING_KINDS = Object.keys(MEANING_PARTS) as MeaningKind[];

export const MAX_NUMBER = 100;

export interface FieldMeaning {
  kind: MeaningKind;
  part: MeaningPart;
  /** Says which fields belong together. */
  number: number;
}

/** The words of one language for the kinds and parts. */
export interface MeaningWords {
  kinds: Readonly<Record<MeaningKind, string>>;
  parts: Readonly<Record<MeaningPart, string>>;
}

type CustomData = Record<string, unknown> | undefined;

interface SceneElement {
  id: string;
  isDeleted?: boolean;
  customData?: CustomData;
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_NUMBER;

/** Whether the kind has this part. */
export const hasPart = (kind: MeaningKind, part: string): part is MeaningPart =>
  (MEANING_PARTS[kind] as readonly string[]).includes(part);

/** The meaning of an element; an unknown or broken value counts as none. */
export function readMeaning(element: { customData?: CustomData }): FieldMeaning | null {
  const value = element.customData?.[KEY];
  if (typeof value !== 'object' || value === null) return null;
  const { kind, part, number } = value as Record<string, unknown>;
  const known = MEANING_KINDS.find((candidate) => candidate === kind);
  if (!known || typeof part !== 'string' || !hasPart(known, part) || !isNumber(number)) return null;
  return { kind: known, part, number };
}

/** What was typed as a number, or `null` when it is no whole number from 1 to 100. */
export function checkNumber(input: string): number | null {
  const number = /^\s*\d+\s*$/.test(input) ? Number(input) : null;
  return isNumber(number) ? number : null;
}

/** What two meanings are compared by. */
export const meaningKey = ({ kind, part, number }: FieldMeaning): string =>
  `${kind}/${part}/${number}`;

/**
 * The custom data with the meaning, `undefined` when nothing is left; the same object when nothing changes. "None"
 * (`null`) takes away only a meaning that can be read: a value of a later version or a broken one stays.
 */
export function withMeaning(customData: CustomData, meaning: FieldMeaning | null): CustomData {
  const current = readMeaning({ customData });
  if (meaning) {
    if (current && meaningKey(current) === meaningKey(meaning)) return customData;
    const { kind, part, number } = meaning;
    return { ...customData, [KEY]: { kind, part, number } };
  }
  if (!current) return customData;
  const rest = { ...customData };
  delete rest[KEY];
  return Object.keys(rest).length > 0 ? rest : undefined;
}

/** Whether another element on the board has the same meaning, part and number. */
export function meaningTaken(
  elements: readonly SceneElement[],
  ownId: string,
  meaning: FieldMeaning,
): boolean {
  const wanted = meaningKey(meaning);
  return elements.some((element) => {
    if (element.id === ownId || element.isDeleted) return false;
    const other = readMeaning(element);
    return other !== null && meaningKey(other) === wanted;
  });
}

/** The lowest number that no other element of the board has for this part, `null` when all are used. */
export function proposedNumber(
  elements: readonly SceneElement[],
  ownId: string,
  kind: MeaningKind,
  part: MeaningPart,
): number | null {
  for (let number = 1; number <= MAX_NUMBER; number++) {
    if (!meaningTaken(elements, ownId, { kind, part, number })) return number;
  }
  return null;
}

/** "Action 1: Who". */
export const meaningText = (
  { kind, part, number }: FieldMeaning,
  { kinds, parts }: MeaningWords,
): string => `${kinds[kind]} ${number}: ${parts[part]}`;
