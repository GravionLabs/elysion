import type { Box } from './geometry.js';

/**
 * Headings of the workshop templates that are not locked, because people write their own over them. As long as nobody did,
 * they are labels. The test that reads every template fails when one is missing here.
 */
const HEADINGS: ReadonlySet<string> = new Set([
  ...[1, 2, 3, 4, 5, 6].flatMap((number) => [`Topic ${number}`, `Thema ${number}`]),
  'Why did it happen?',
  'Warum ist es passiert?',
  'Why did we not notice earlier?',
  'Warum haben wir es nicht früher gemerkt?',
]);

export function isTemplateHeading(text: string): boolean {
  return HEADINGS.has(text.trim());
}

/** Two notes of a pile are at most this far apart, in both directions. A copy made in the canvas is 10 away. */
const PILE_STEP = 4;

interface Note {
  readonly text: string;
  readonly box: Box | undefined;
}

/**
 * The notes that wait in a pile: the same text and size, one on top of the other. The templates have such supplies with a
 * text on each note ("Person", "done"); one that was dragged away from its pile is content. The caller
 * passes only notes that lie in no field.
 */
export function pilesOf<T extends Note>(notes: readonly T[]): Set<T> {
  // By cells as large as the step: a neighbor is in the same cell or in one next to it, so no note is compared with all.
  const cells = new Map<string, { note: T; box: Box }[]>();
  const cellOf = (value: number) => Math.floor(value / PILE_STEP);
  const keyOf = (note: T, box: Box, column: number, row: number) =>
    JSON.stringify([column, row, box.width, box.height, note.text]);
  const placed = notes.flatMap((note) => (note.box ? [{ note, box: note.box }] : []));
  for (const entry of placed) {
    const key = keyOf(entry.note, entry.box, cellOf(entry.box.x), cellOf(entry.box.y));
    const cell = cells.get(key);
    if (cell) cell.push(entry);
    else cells.set(key, [entry]);
  }

  const hasNeighbor = ({ note, box }: { note: T; box: Box }) =>
    [0, -1, 1].some((right) =>
      [0, -1, 1].some((down) =>
        cells
          .get(keyOf(note, box, cellOf(box.x) + right, cellOf(box.y) + down))
          ?.some(
            (other) =>
              other.note !== note &&
              Math.abs(other.box.x - box.x) <= PILE_STEP &&
              Math.abs(other.box.y - box.y) <= PILE_STEP,
          ),
      ),
    );
  return new Set(placed.filter(hasNeighbor).map(({ note }) => note));
}
