/** The parts of each kind. Boards store these words: more may come, none is renamed (ADR 0042). */
const PARTS = {
  action: ['what', 'who', 'by-when', 'success'],
  'past-action': ['what', 'who', 'status', 'effect'],
} as const;

export type MeaningKind = keyof typeof PARTS;
export type MeaningPart<K extends MeaningKind = MeaningKind> = (typeof PARTS)[K][number];

/** What a field means, for example part `who` of action 1. */
export interface Meaning {
  kind: MeaningKind;
  part: MeaningPart;
  number: number;
}

const MAX_NUMBER = 100;

export function partsOf<K extends MeaningKind>(kind: K): readonly MeaningPart<K>[] {
  return PARTS[kind];
}

/** The meaning in `customData.elysionMeaning`. An unknown or broken value is no meaning. */
export function toMeaning(value: unknown): Meaning | null {
  if (typeof value !== 'object' || value === null) return null;
  const { kind, part, number } = value as Record<string, unknown>;
  if (kind !== 'action' && kind !== 'past-action') return null;
  const known = partsOf<MeaningKind>(kind).find((candidate) => candidate === part);
  if (known === undefined) return null;
  if (typeof number !== 'number' || !Number.isInteger(number)) return null;
  if (number < 1 || number > MAX_NUMBER) return null;
  return { kind, part: known, number };
}

/** A meaning as a caller names it: words nobody knows are allowed and match no field. */
export interface MeaningRef {
  kind: string;
  part: string;
  number: number;
}

/** One text for each meaning, the same for two fields that mean the same. */
export function meaningKey({ kind, part, number }: MeaningRef): string {
  return `${kind}/${part}/${number}`;
}
