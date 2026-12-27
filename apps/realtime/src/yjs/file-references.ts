import * as Y from 'yjs';

const ELEMENTS_KEY = 'elements';

/** The backend's `FileTypes.IsValidFileId`: no other id can name a stored file. */
const FILE_ID = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * The files a document's canvas uses (ADR 0039): the `fileId` of every `image` element that is not deleted, sorted and
 * without repeats. The `files` map is no help: an entry is never removed from it.
 */
export function fileReferences(doc: Y.Doc): string[] {
  const used = new Set<string>();
  for (const value of doc.getMap<unknown>(ELEMENTS_KEY).values()) {
    if (typeof value !== 'object' || value === null) continue;
    const { type, isDeleted, fileId } = value as Record<string, unknown>;
    if (type !== 'image') continue;
    if (isDeleted !== true && typeof fileId === 'string' && FILE_ID.test(fileId)) used.add(fileId);
  }
  return [...used].sort();
}

/**
 * {@link fileReferences} of a stored state, such as a kept version. Throws when the state cannot be read as a whole: a
 * list of a part of it would miss files.
 */
export function storedFileReferences(state: Uint8Array): string[] {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    if (doc.store.pendingStructs || doc.store.pendingDs) {
      throw new Error('The stored document is incomplete');
    }
    return fileReferences(doc);
  } finally {
    doc.destroy();
  }
}
