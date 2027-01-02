import { type Box, boxOf, inReadingOrder, smallestAround } from './geometry.js';
import { type Meaning, toMeaning } from './meaning.js';
import { type RawElement, customValue, liveElements, writtenText } from './scene.js';
import { isTemplateHeading, pilesOf } from './template-texts.js';

/** A text on the board. */
export interface Content {
  /** The element to change or to point at: the shape of a note, otherwise the text element. */
  id: string;
  /** `typed`: written into the field itself; `note`: a shape with a text; `text`: a text element of its own. */
  kind: 'typed' | 'note' | 'text';
  /** As it was written, without the line breaks that the canvas added. */
  text: string;
}

interface Contents {
  /** What people wrote, in reading order. */
  contents: Content[];
  /** The texts of the template: locked ones, and headings that nobody has written over. */
  labels: { id: string; text: string }[];
  /** How many stamps of each kind, for example `{ ThumbsUp: 3 }`. */
  stamps: Record<string, number>;
}

/** An element with a name or a meaning, and what lies in it. */
export interface Field extends Contents {
  id: string;
  name: string | null;
  meaning: Meaning | null;
  /** Another field of the board has the same name; upper and lower case and spaces around `/` make no difference. */
  doubleName: boolean;
  /** Another field of the board has the same kind, part and number. */
  doubleMeaning: boolean;
}

/** Fields in reading order, and what lies in none of them. */
export interface Place extends Contents {
  fields: Field[];
}

/** A frame. */
export interface Area extends Place {
  id: string;
  name: string | null;
}

export interface Board {
  areas: Area[];
  /** What is in no area; everything on a board without frames. */
  outside: Place;
}

/** Something that lies on the board, before it is known where it belongs. */
interface Item {
  readonly element: RawElement;
  readonly box: Box | undefined;
}

interface TextItem extends Item, Content {
  readonly locked: boolean;
  /** The field the text is typed into; such a text belongs there wherever it is drawn. */
  readonly typedInto: string | undefined;
}

interface Found {
  readonly texts: TextItem[];
  readonly stamps: string[];
}

const SHAPES: ReadonlySet<unknown> = new Set(['rectangle', 'ellipse', 'diamond']);
const FRAMES: ReadonlySet<unknown> = new Set(['frame', 'magicframe']);

const filledText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

const nameOf = (element: RawElement) => filledText(customValue(element, 'elysionSlot'));
const meaningOf = (element: RawElement) => toMeaning(customValue(element, 'elysionMeaning'));
const stampOf = (element: RawElement) => filledText(customValue(element, 'elysionStamp'));
const isField = (element: RawElement) => nameOf(element) !== null || meaningOf(element) !== null;
const itemOf = (element: RawElement): Item => ({ element, box: boxOf(element) });

function textItem(element: RawElement, byId: ReadonlyMap<string, RawElement>): TextItem {
  const containerId = element['containerId'];
  const container = typeof containerId === 'string' ? byId.get(containerId) : undefined;
  const shape = container && SHAPES.has(container['type']) ? container : undefined;
  const text = writtenText(element);
  const locked = element['locked'] === true;
  const own = { element, box: boxOf(element), id: element.id, text, locked };
  if (shape && isField(shape)) {
    // A field that is locked is not a label: only its text can be one.
    return { ...own, box: own.box ?? boxOf(shape), kind: 'typed', typedInto: shape.id };
  }
  if (shape) {
    return {
      element: shape,
      box: boxOf(shape),
      id: shape.id,
      text,
      locked: locked || shape['locked'] === true,
      kind: 'note',
      typedInto: undefined,
    };
  }
  return isField(element)
    ? { ...own, kind: 'typed', typedInto: element.id }
    : { ...own, kind: 'text', typedInto: undefined };
}

/** The keys that more than one of the fields has. */
function doublesOf(keys: readonly (string | null)[]): Set<string | null> {
  const seen = new Set<string | null>();
  return new Set(keys.filter((key) => key !== null && (seen.has(key) || !seen.add(key))));
}

// Split and trim: an expression with blanks before the slash takes quadratic time on a long run of them (#1419).
const nameKey = (element: RawElement) =>
  nameOf(element)
    ?.toLowerCase()
    .split('/')
    .map((part) => part.trim())
    .join('/') ?? null;

function meaningKey(element: RawElement): string | null {
  const meaning = meaningOf(element);
  return meaning && `${meaning.kind}/${meaning.part}/${meaning.number}`;
}

function contentsOf({ texts, stamps }: Found): Contents {
  const ordered = inReadingOrder(texts);
  const isLabel = (item: TextItem) =>
    item.locked || (item.kind === 'note' && isTemplateHeading(item.text));
  const counts = new Map<string, number>();
  for (const stamp of stamps) counts.set(stamp, (counts.get(stamp) ?? 0) + 1);
  return {
    contents: ordered
      .filter((item) => !isLabel(item))
      .map(({ id, kind, text }) => ({ id, kind, text })),
    labels: ordered.filter(isLabel).map(({ id, text }) => ({ id, text })),
    stamps: Object.fromEntries(counts),
  };
}

/**
 * Reads a scene (`{ elements }` in the form of an `.excalidraw` file) as areas with their fields, contents, labels and
 * stamps. Any value gives a result: what is missing or wrong counts as not there.
 */
export function readBoard(scene: unknown): Board {
  const elements = liveElements(scene);
  const byId = new Map(elements.map((element) => [element.id, element]));
  const frames = elements.filter((element) => FRAMES.has(element['type'])).map(itemOf);
  const fields = elements.filter(isField).map(itemOf);

  // Each element belongs to a field or, in none, to the area (`undefined`: outside of all).
  const areaAround = smallestAround(frames);
  const areaIds = new Set(frames.map(({ element }) => element.id));
  const areaOf = ({ element, box }: Item): string | undefined => {
    if (areaIds.has(element.id)) return element.id;
    const frameId = element['frameId'];
    return typeof frameId === 'string' && areaIds.has(frameId)
      ? frameId
      : areaAround(box)?.element.id;
  };
  const fieldAround = smallestAround(fields);

  const inField = new Map<string, Found>();
  const inArea = new Map<string | undefined, Found>();
  const foundIn = <K>(places: Map<K, Found>, key: K): Found => {
    const found = places.get(key) ?? { texts: [], stamps: [] };
    places.set(key, found);
    return found;
  };
  const fieldOf = (item: Item) => fieldAround(item.box)?.element.id;
  const placeOf = (item: Item, field: string | undefined): Found =>
    field === undefined ? foundIn(inArea, areaOf(item)) : foundIn(inField, field);

  const texts: TextItem[] = [];
  for (const element of elements) {
    if (element['type'] !== 'text') continue;
    const stamp = stampOf(element);
    if (stamp !== null) {
      const item = itemOf(element);
      placeOf(item, fieldOf(item)).stamps.push(stamp);
    } else if (filledText(writtenText(element)) !== null) {
      texts.push(textItem(element, byId));
    }
  }
  // Looked up once per text: a text in no field is compared with every field.
  const fieldOfText = new Map(texts.map((item) => [item, item.typedInto ?? fieldOf(item)]));
  // A supply waits beside the fields: what lies in a field was put there, also when two such notes are stacked.
  const piles = pilesOf(
    texts.filter(
      (item) => item.kind === 'note' && !item.locked && fieldOfText.get(item) === undefined,
    ),
  );
  for (const item of texts) {
    if (!piles.has(item)) placeOf(item, fieldOfText.get(item)).texts.push(item);
  }

  const doubleNames = doublesOf(fields.map(({ element }) => nameKey(element)));
  const doubleMeanings = doublesOf(fields.map(({ element }) => meaningKey(element)));
  const fieldsByArea = Map.groupBy(fields, areaOf);
  const readPlace = (area: string | undefined): Place => ({
    fields: inReadingOrder(fieldsByArea.get(area) ?? []).map(({ element }) => ({
      id: element.id,
      name: nameOf(element),
      meaning: meaningOf(element),
      doubleName: doubleNames.has(nameKey(element)),
      doubleMeaning: doubleMeanings.has(meaningKey(element)),
      ...contentsOf(foundIn(inField, element.id)),
    })),
    ...contentsOf(foundIn(inArea, area)),
  });
  return {
    areas: inReadingOrder(frames).map(({ element }) => ({
      id: element.id,
      name: filledText(element['name']),
      ...readPlace(element.id),
    })),
    outside: readPlace(undefined),
  };
}
