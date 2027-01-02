import type { Area, Board, Content, Field, Place } from '@elysion/board-fields';

/** About how many characters of JSON one part has. */
const PART_LENGTH = 20_000;
/** A longer text comes in pieces. */
const TEXT_LENGTH = 5000;
const NAME_LENGTH = 200;

/** `more`: the text goes on in the next piece, which has the same id. */
type Piece<T> = T & { more?: true };

interface Contents {
  contents: Piece<Content>[];
  labels: Piece<{ id: string; text: string }>[];
  stamps: { stamp: string; count: number }[];
}
/** `continued`: it began in the part before. */
type FieldPart = Omit<Field, keyof Contents> & Contents & { continued?: true };
type PlacePart = Contents & { fields: FieldPart[]; continued?: true };
type AreaPart = Pick<Area, 'id' | 'name'> & PlacePart;

export interface BoardPart {
  areas: AreaPart[];
  outside: PlacePart | null;
  /** Where the next part begins, or `null` after the last one. */
  nextStart: number | null;
}

type Entry =
  | { list: 'contents'; value: Contents['contents'][number] }
  | { list: 'labels'; value: Contents['labels'][number] }
  | { list: 'stamps'; value: Contents['stamps'][number] };

/** One thing of the board and where it is; without an entry it is the place or the field itself. */
export interface Step {
  /** `null`: outside of all areas. */
  area: Pick<Area, 'id' | 'name'> | null;
  field?: Omit<Field, keyof Contents>;
  entry?: Entry;
}

/** At most `length` UTF-16 units each, and no character cut in two. */
function piecesOf<T extends { text: string }>(item: T): Piece<T>[] {
  const pieces: Piece<T>[] = [];
  let start = 0;
  do {
    let end = Math.min(start + TEXT_LENGTH, item.text.length);
    if (end < item.text.length && /[\uD800-\uDBFF]/.test(item.text.charAt(end - 1))) end--;
    const piece = { ...item, text: item.text.slice(start, end) };
    pieces.push(end < item.text.length ? { ...piece, more: true } : piece);
    start = end;
  } while (start < item.text.length);
  return pieces;
}

const shortened = (name: string) =>
  name.length > NAME_LENGTH ? `${name.slice(0, NAME_LENGTH).toWellFormed()}…` : name;

const entriesOf = ({ contents, labels, stamps }: Place | Field): Entry[] => [
  ...contents.flatMap(piecesOf).map((value) => ({ list: 'contents' as const, value })),
  ...labels.flatMap(piecesOf).map((value) => ({ list: 'labels' as const, value })),
  ...Object.entries(stamps).map(([stamp, count]) => ({
    list: 'stamps' as const,
    value: { stamp: shortened(stamp), count },
  })),
];

function stepsOfPlace(area: Step['area'], place: Place): Step[] {
  return [
    { area },
    ...entriesOf(place).map((entry) => ({ area, entry })),
    ...place.fields.flatMap((found) => {
      const { contents: _c, labels: _l, stamps: _s, ...rest } = found;
      const field = { ...rest, name: rest.name === null ? null : shortened(rest.name) };
      return [{ area, field }, ...entriesOf(found).map((entry) => ({ area, field, entry }))];
    }),
  ];
}

/** The board as one list in reading order, what is outside of the areas last. With `areaId` only that area. */
export function stepsOf(board: Board, areaId?: string): Step[] {
  const areas = board.areas
    .filter(({ id }) => areaId === undefined || id === areaId)
    .flatMap((area) =>
      stepsOfPlace({ id: area.id, name: area.name === null ? null : shortened(area.name) }, area),
    );
  return areaId === undefined ? [...areas, ...stepsOfPlace(null, board.outside)] : areas;
}

const noContents = (): Contents => ({ contents: [], labels: [], stamps: [] });

/** The part of the list that begins at `start`: at least one step, and as many as fit. */
export function partOf(steps: readonly Step[], start: number): BoardPart {
  const areas: AreaPart[] = [];
  let outside: PlacePart | null = null;
  let place: PlacePart | undefined;
  let field: FieldPart | undefined;
  let length = 0;
  let previous: Step | undefined;
  let index = start;
  for (; index < steps.length; index++) {
    const step = steps[index];
    const newPlace = !place || step.area !== previous?.area;
    const newField = step.field !== undefined && (newPlace || step.field !== previous?.field);
    length += JSON.stringify([
      step.entry?.value,
      newPlace && [step.area, noContents()],
      newField && [step.field, noContents()],
    ]).length;
    if (length > PART_LENGTH && index > start) break;

    if (!place || newPlace) {
      const began = step.field !== undefined || step.entry !== undefined;
      place = { ...(began && { continued: true }), ...noContents(), fields: [] };
      if (step.area) {
        const area = { ...step.area, ...place };
        areas.push(area);
        place = area;
      } else {
        outside = place;
      }
    }
    if (step.field && newField) {
      field = { ...step.field, ...(step.entry && { continued: true }), ...noContents() };
      place.fields.push(field);
    }
    if (step.entry) {
      const target: Contents = step.field && field ? field : place;
      // The list and the value of an entry belong together, which TypeScript does not follow here.
      (target[step.entry.list] as unknown[]).push(step.entry.value);
    }
    previous = step;
  }
  return { areas, outside, nextStart: index < steps.length ? index : null };
}
