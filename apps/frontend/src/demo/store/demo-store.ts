import type { DemoData } from './demo-data';

/** The bytes of an image or picture. Not a `Blob`: some browsers do not keep one in IndexedDB. */
export interface StoredFile {
  type: string;
  bytes: ArrayBuffer;
}

/** A change of the stored files, by their keys. Copying a file that is not there does nothing. */
export type FileChange =
  | { kind: 'put'; key: string; file: StoredFile }
  | { kind: 'copy'; key: string; to: string }
  | { kind: 'remove'; key: string };

/**
 * Where the demo backend keeps its data. A store that is empty or holds data of another version starts with the seed it was
 * made with, so nobody has to ask whether this is the first visit.
 */
export interface DemoStore {
  /**
   * Reads the data, or changes it: `work` gets a copy of its own, and what it does to that copy is saved as one transaction
   * before the promise resolves, together with the changes of files it adds to `files`. When `work` throws or the saving fails,
   * the promise rejects and what is stored is as before. `work` is synchronous, because a transaction does not wait for
   * anything else.
   */
  transaction<T>(
    mode: 'read' | 'write',
    work: (data: DemoData, files: FileChange[]) => T,
  ): Promise<T>;

  /** The stored file, or `null` when there is none. */
  file(key: string): Promise<StoredFile | null>;

  /** Removes everything; the next transaction starts with the seed again. */
  clear(): Promise<void>;
}
