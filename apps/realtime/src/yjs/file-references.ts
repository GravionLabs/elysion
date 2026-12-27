import type * as Y from 'yjs';

const ELEMENTS_KEY = 'elements';
const FILES_KEY = 'files';

/** The backend's `FileTypes.IsValidFileId`: no other id can name a stored file. */
const FILE_ID = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * The files the board's canvas uses (ADR 0039): the `fileId` of every `image` element that is not deleted, sorted and
 * without repeats. The `files` map is no help, an entry is never removed from it; it only tells, with the deleted
 * images, that the board ever had a file. `null` for a board that never had one: there is nothing to report.
 */
export function fileReferences(doc: Y.Doc): string[] | null {
  const used = new Set<string>();
  let hadFile = doc.getMap(FILES_KEY).size > 0;
  for (const value of doc.getMap<unknown>(ELEMENTS_KEY).values()) {
    if (typeof value !== 'object' || value === null) continue;
    const { type, isDeleted, fileId } = value as Record<string, unknown>;
    if (type !== 'image') continue;
    hadFile = true;
    if (isDeleted !== true && typeof fileId === 'string' && FILE_ID.test(fileId)) used.add(fileId);
  }
  return hadFile ? [...used].sort() : null;
}
