/**
 * Restoring a version of a board, without I/O: the counterpart of `apps/realtime/src/yjs/restore.ts` (ADR 0032) for a board
 * that `LocalBoardSocket` keeps.
 */
import { equalityDeep } from 'lib0/function';
import * as Y from 'yjs';

type StoredElement = Record<string, unknown>;

const isElement = (value: unknown): value is StoredElement =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const versionOf = (element: StoredElement | undefined): number =>
  typeof element?.['version'] === 'number' ? element['version'] : 0;

/** Whether two elements are the same except for the fields that change with every write. */
function sameContent(a: StoredElement, b: StoredElement): boolean {
  const content = (element: StoredElement) => ({
    ...element,
    version: 0,
    versionNonce: 0,
    updated: 0,
  });
  return equalityDeep(content(a), content(b));
}

/**
 * The changes that put the content of `version` on the board `live`, both as Yjs states. They are written on top, because
 * merging an older state into a board changes nothing: every element of the version gets its content back with a version
 * number above the live one, and every live element that the version lacks is marked deleted. So every open canvas takes
 * them over, and none brings the old content back. Of the files only those that the images of the version show are added;
 * the timer and the comments stay as they are.
 */
export function restoreChanges(
  live: Uint8Array | null,
  version: Uint8Array,
  now = Date.now(),
): Uint8Array {
  const board = new Y.Doc();
  const wanted = new Y.Doc();
  try {
    if (live) Y.applyUpdate(board, live);
    Y.applyUpdate(wanted, version);
    const before = Y.encodeStateVector(board);
    board.transact(() => {
      restoreElements(board, wanted, now);
      restoreFiles(board, wanted);
    });
    return Y.encodeStateAsUpdate(board, before);
  } finally {
    board.destroy();
    wanted.destroy();
  }
}

function restoreElements(board: Y.Doc, wanted: Y.Doc, now: number): void {
  const live = board.getMap<unknown>('elements');
  const kept = wanted.getMap<unknown>('elements');
  const write = (id: string, element: StoredElement, above: number) =>
    live.set(id, {
      ...element,
      version: above + 1,
      versionNonce: Math.floor(Math.random() * 2 ** 31),
      updated: now,
    });
  for (const [id, element] of kept.entries()) {
    if (!isElement(element)) continue;
    const value = live.get(id);
    const current = isElement(value) ? value : undefined;
    const done = current ? sameContent(current, element) : element['isDeleted'] === true;
    if (!done) write(id, element, Math.max(versionOf(element), versionOf(current)));
  }
  for (const [id, element] of live.entries()) {
    if (kept.has(id) || !isElement(element) || element['isDeleted'] === true) continue;
    write(id, { ...element, isDeleted: true }, versionOf(element));
  }
}

function restoreFiles(board: Y.Doc, wanted: Y.Doc): void {
  const files = board.getMap<unknown>('files');
  const kept = wanted.getMap<unknown>('files');
  for (const element of wanted.getMap<unknown>('elements').values()) {
    if (!isElement(element) || element['type'] !== 'image' || element['isDeleted'] === true)
      continue;
    const id = element['fileId'];
    if (typeof id === 'string' && kept.has(id) && !files.has(id)) files.set(id, kept.get(id));
  }
}
