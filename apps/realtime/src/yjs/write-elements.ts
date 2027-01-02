import { randomInt } from 'node:crypto';
import * as Y from 'yjs';
import { sameContent } from './restore.js';

const ELEMENTS_KEY = 'elements';
const FILES_KEY = 'files';
/** Where the canvas keeps the agenda of a board: `{ items }` under `agenda` of the map `session`. */
const SESSION_KEY = 'session';
const AGENDA_KEY = 'agenda';

/** The most live elements a board holds (ADR 0026), as in the canvas (`apps/frontend-canvas/src/yjs/excalidraw-binding.ts`). */
export const MAX_ELEMENTS = 20_000;

/** `replace`: the board gets exactly these elements (`PUT`). `merge`: these elements are added or changed, field by field (`PATCH`). */
export type WriteMode = 'replace' | 'merge';

export interface WriteElementsResult {
  /** Elements added or changed. */
  changed: number;
  /** Live elements marked deleted. */
  deleted: number;
}

/** A write the board does not take: `invalid` is a malformed element (400), `limit` a change over a limit of the board (422). */
export class ElementsRejectedError extends Error {
  constructor(
    message: string,
    readonly reason: 'invalid' | 'limit',
  ) {
    super(message);
    this.name = 'ElementsRejectedError';
  }
}

type Element = Record<string, unknown>;

/** The element types a script may write: the drawing tools of the canvas. Embeds and iframes are not (their content is a page). */
const TYPES = new Set([
  'rectangle',
  'diamond',
  'ellipse',
  'arrow',
  'line',
  'freedraw',
  'text',
  'image',
  'frame',
]);

/** An element id as Excalidraw makes them (a nanoid); the same rule as a file id. */
const ID = /^[A-Za-z0-9_-]{1,128}$/;

/** The fields the server sets on every write, whatever the body says. */
const SERVER_FIELDS = ['version', 'versionNonce', 'updated'] as const;

const NUMBER_FIELDS = [
  'x',
  'y',
  'width',
  'height',
  'angle',
  'strokeWidth',
  'roughness',
  'opacity',
  'seed',
  'fontSize',
  'fontFamily',
  'lineHeight',
];
const STRING_FIELDS = [
  'strokeColor',
  'backgroundColor',
  'fillStyle',
  'strokeStyle',
  'text',
  'originalText',
  'textAlign',
  'verticalAlign',
  'status',
  'index',
];
const NULLABLE_STRING_FIELDS = [
  'fileId',
  'containerId',
  'frameId',
  'link',
  'startArrowhead',
  'endArrowhead',
  'name',
];
const BOOLEAN_FIELDS = ['locked', 'isDeleted', 'autoResize', 'simulatePressure', 'elbowed'];
const NULLABLE_OBJECT_FIELDS = [
  'roundness',
  'startBinding',
  'endBinding',
  'crop',
  'customData',
  'lastCommittedPoint',
];

/** A link that runs code when it is opened; anything else (a web address, a link to an element) is the canvas's to handle. */
const SCRIPT_LINK = /^\s*(javascript|data|vbscript):/i;

const isRecord = (value: unknown): value is Element =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const isPoint = (value: unknown): boolean =>
  Array.isArray(value) && value.length === 2 && value.every(isNumber);
const versionOf = (element: Element | undefined): number =>
  typeof element?.version === 'number' ? element.version : 0;

/** The message of a field of the wrong type, or `null` when every known field of `raw` has its type. */
function fieldError(raw: Element): string | null {
  for (const key of NUMBER_FIELDS) {
    if (key in raw && !isNumber(raw[key])) return `${key} must be a number`;
  }
  for (const key of STRING_FIELDS) {
    if (key in raw && typeof raw[key] !== 'string') return `${key} must be text`;
  }
  for (const key of NULLABLE_STRING_FIELDS) {
    if (key in raw && raw[key] !== null && typeof raw[key] !== 'string')
      return `${key} must be text or null`;
  }
  for (const key of BOOLEAN_FIELDS) {
    if (key in raw && typeof raw[key] !== 'boolean') return `${key} must be true or false`;
  }
  for (const key of NULLABLE_OBJECT_FIELDS) {
    if (key in raw && raw[key] !== null && !isRecord(raw[key]))
      return `${key} must be an object or null`;
  }
  if ('groupIds' in raw) {
    const ids = raw.groupIds;
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string'))
      return 'groupIds must be a list of texts';
  }
  if ('points' in raw && (!Array.isArray(raw.points) || !raw.points.every(isPoint))) {
    return 'points must be a list of [x, y] numbers';
  }
  if ('pressures' in raw && (!Array.isArray(raw.pressures) || !raw.pressures.every(isNumber))) {
    return 'pressures must be a list of numbers';
  }
  if ('scale' in raw && !isPoint(raw.scale)) return 'scale must be [x, y] numbers';
  if ('boundElements' in raw && raw.boundElements !== null) {
    const bound = raw.boundElements;
    if (
      !Array.isArray(bound) ||
      !bound.every((entry) => isRecord(entry) && typeof entry.id === 'string')
    ) {
      return 'boundElements must be null or a list of { id, type }';
    }
  }
  if (typeof raw.link === 'string' && SCRIPT_LINK.test(raw.link)) {
    return 'link must not run a script';
  }
  if (typeof raw.index === 'string' && !isOrderKey(raw.index)) {
    return 'index is not a fractional index';
  }
  return null;
}

/** What a new element of `type` has when the body leaves a field out: the defaults of Excalidraw's own new elements. */
function defaultsOf(type: string, id: string, raw: Element): Element {
  const base: Element = {
    id,
    type,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    angle: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: randomInt(1, 2 ** 31 - 1),
    isDeleted: false,
    boundElements: null,
    link: null,
    locked: false,
  };
  const width = isNumber(raw.width) ? raw.width : 0;
  const height = isNumber(raw.height) ? raw.height : 0;
  switch (type) {
    case 'text': {
      const text = typeof raw.text === 'string' ? raw.text : '';
      return {
        ...base,
        text,
        originalText: text,
        fontSize: 20,
        fontFamily: 5,
        textAlign: 'left',
        verticalAlign: 'top',
        containerId: null,
        autoResize: true,
        lineHeight: 1.25,
      };
    }
    case 'arrow':
    case 'line':
      return {
        ...base,
        points: [
          [0, 0],
          [width, height],
        ],
        lastCommittedPoint: null,
        startBinding: null,
        endBinding: null,
        startArrowhead: null,
        endArrowhead: type === 'arrow' ? 'arrow' : null,
        ...(type === 'arrow' ? { elbowed: false } : {}),
      };
    case 'freedraw':
      return {
        ...base,
        points: [],
        pressures: [],
        simulatePressure: true,
        lastCommittedPoint: null,
      };
    case 'image':
      return { ...base, fileId: null, status: 'saved', scale: [1, 1], crop: null };
    case 'frame':
      return { ...base, name: null };
    default:
      return base;
  }
}

function withoutServerFields(raw: Element): Element {
  const copy = { ...raw };
  for (const key of SERVER_FIELDS) delete copy[key];
  return copy;
}

export interface ElementsWritePlan {
  /** The elements to set, by id, in the order of the body (then the deletions of a replace). */
  writes: Map<string, Element>;
  result: WriteElementsResult;
}

/**
 * Works out what a write of the public API (#961) does to the board's live document, without changing it: every element is
 * checked, completed with Excalidraw's defaults when it is new, given a `version` above the live one (as a restore does,
 * ADR 0032, so that no client's older copy wins over it), and an index on top of the board when it has none. A `replace`
 * also marks every live element the body lacks as deleted. Throws {@link ElementsRejectedError} when the body is not valid or the
 * board would hold more than `maxElements` live elements, as a client is refused (ADR 0026).
 */
export function planElementsWrite(
  doc: Y.Doc,
  mode: WriteMode,
  input: unknown,
  maxElements = MAX_ELEMENTS,
): ElementsWritePlan {
  if (!Array.isArray(input)) {
    throw new ElementsRejectedError('elements must be a list.', 'invalid');
  }
  if (input.length > maxElements) {
    throw new ElementsRejectedError(`A board holds at most ${maxElements} elements.`, 'limit');
  }
  const live = doc.getMap<unknown>(ELEMENTS_KEY);
  const files = doc.getMap<unknown>(FILES_KEY);
  const seen = new Set<string>();
  const writes = new Map<string, Element>();
  const result: WriteElementsResult = { changed: 0, deleted: 0 };
  const unindexed: Element[] = [];

  input.forEach((raw: unknown, position) => {
    const where = `elements[${position}]`;
    if (!isRecord(raw)) throw new ElementsRejectedError(`${where} must be an object.`, 'invalid');
    const id = raw.id;
    if (typeof id !== 'string' || !ID.test(id)) {
      throw new ElementsRejectedError(
        `${where}.id must be 1 to 128 letters, digits, - or _.`,
        'invalid',
      );
    }
    if (seen.has(id))
      throw new ElementsRejectedError(`${where}: the id ${id} is twice.`, 'invalid');
    seen.add(id);
    const error = fieldError(raw);
    if (error) throw new ElementsRejectedError(`${where}: ${error}.`, 'invalid');

    const stored = live.get(id);
    const current = isRecord(stored) ? stored : undefined;
    const type = raw.type ?? (mode === 'merge' ? current?.type : undefined);
    if (typeof type !== 'string' || !TYPES.has(type)) {
      throw new ElementsRejectedError(
        `${where}.type must be one of ${[...TYPES].join(', ')}.`,
        'invalid',
      );
    }
    if (current && current.type !== type) {
      throw new ElementsRejectedError(`${where}: the type of an element cannot change.`, 'invalid');
    }

    const given = withoutServerFields(raw);
    const next: Element =
      mode === 'merge' && current
        ? { ...current, ...given }
        : { ...defaultsOf(type, id, raw), ...given };
    // A replaced element keeps what the body does not say about its place and its look.
    if (typeof next.index !== 'string' && typeof current?.index === 'string') {
      next.index = current.index;
    }
    if (!('seed' in given) && isNumber(current?.seed)) next.seed = current.seed;
    const wasLive = current !== undefined && current.isDeleted !== true;
    if (next.isDeleted === true && !wasLive) return; // nothing to delete
    if (next.type === 'image' && next.isDeleted !== true) {
      if (typeof next.fileId !== 'string' || !files.has(next.fileId)) {
        throw new ElementsRejectedError(
          `${where}.fileId must name an image of the board (images cannot be uploaded through the API).`,
          'invalid',
        );
      }
    }
    if (current && sameContent(current, next)) return;

    next.version = versionOf(current) + 1;
    writes.set(id, next);
    if (typeof next.index !== 'string') unindexed.push(next);
    if (next.isDeleted === true) result.deleted += 1;
    else result.changed += 1;
  });

  if (mode === 'replace') {
    for (const [id, value] of live.entries()) {
      if (seen.has(id) || !isRecord(value) || value.isDeleted === true) continue;
      writes.set(id, { ...value, isDeleted: true, version: versionOf(value) + 1 });
      result.deleted += 1;
    }
  }

  // New elements without an index go on top of the board, in the order of the body.
  let top: string | null = null;
  const consider = (value: unknown) => {
    if (!isRecord(value) || typeof value.index !== 'string' || !isOrderKey(value.index)) return;
    if (top === null || value.index > top) top = value.index;
  };
  for (const value of live.values()) consider(value);
  for (const value of writes.values()) consider(value);
  for (const element of unindexed) {
    top = keyAfter(top);
    element.index = top;
  }

  let liveBefore = 0;
  let liveAfter = 0;
  for (const [id, value] of live.entries()) {
    const isLive = isRecord(value) && value.isDeleted !== true;
    if (isLive) liveBefore += 1;
    if (!writes.has(id) && isLive) liveAfter += 1;
  }
  for (const value of writes.values()) if (value.isDeleted !== true) liveAfter += 1;
  if (liveAfter > maxElements && liveAfter > liveBefore) {
    throw new ElementsRejectedError(`A board holds at most ${maxElements} elements.`, 'limit');
  }

  const now = Date.now();
  for (const element of writes.values()) {
    element.versionNonce = randomInt(1, 2 ** 31 - 1);
    element.updated = now;
  }
  return { writes, result };
}

/**
 * The Yjs update that sets `writes` on the board, made on a copy of the document: the caller can measure it against the
 * limits (ADR 0026) before the live document sees anything, and then apply it as one update. An `agenda` with items replaces
 * the one of the board in the same transaction.
 */
export function encodeWrites(
  doc: Y.Doc,
  writes: Map<string, Element>,
  agenda: readonly object[] = [],
): Uint8Array {
  const copy = new Y.Doc();
  try {
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    const before = Y.encodeStateVector(copy);
    copy.transact(() => {
      const elements = copy.getMap<unknown>(ELEMENTS_KEY);
      for (const [id, element] of writes) elements.set(id, element);
      if (agenda.length > 0) copy.getMap<unknown>(SESSION_KEY).set(AGENDA_KEY, { items: agenda });
    });
    return Y.encodeStateAsUpdate(copy, before);
  } finally {
    copy.destroy();
  }
}

// Fractional indices (the `index` of an element, Excalidraw's drawing order), as the `fractional-indexing` package that
// Excalidraw uses makes them: an integer part whose first character says its length, then an optional fraction.
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const SMALLEST_INTEGER = `A${'0'.repeat(26)}`;

function integerLength(head: string): number | null {
  if (head >= 'a' && head <= 'z') return head.charCodeAt(0) - 'a'.charCodeAt(0) + 2;
  if (head >= 'A' && head <= 'Z') return 'Z'.charCodeAt(0) - head.charCodeAt(0) + 2;
  return null;
}

/** Whether `key` is a valid fractional index. */
export function isOrderKey(key: string): boolean {
  if (key.length === 0 || key.length > 256 || key === SMALLEST_INTEGER) return false;
  const length = integerLength(key[0]);
  if (length === null || key.length < length) return false;
  for (const character of key.slice(1)) {
    if (!DIGITS.includes(character)) return false;
  }
  return !key.slice(length).endsWith('0');
}

function incrementInteger(integer: string): string | null {
  const head = integer[0];
  const digits = integer.slice(1).split('');
  let carry = true;
  for (let i = digits.length - 1; carry && i >= 0; i -= 1) {
    const digit = DIGITS.indexOf(digits[i]) + 1;
    if (digit === DIGITS.length) {
      digits[i] = '0';
    } else {
      digits[i] = DIGITS[digit];
      carry = false;
    }
  }
  if (!carry) return head + digits.join('');
  if (head === 'Z') return 'a0';
  if (head === 'z') return null;
  const nextHead = String.fromCharCode(head.charCodeAt(0) + 1);
  if (nextHead > 'a') digits.push('0');
  else digits.pop();
  return nextHead + digits.join('');
}

/** A fractional index after `key` (`a0` for the first). */
export function keyAfter(key: string | null): string {
  if (key === null) return 'a0';
  const length = integerLength(key[0]) ?? 1;
  return incrementInteger(key.slice(0, length)) ?? `${key}V`;
}
