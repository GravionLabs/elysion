import type { DemoData } from './demo-data';

/**
 * Where the demo backend keeps its data. A store that is empty or holds data of another version starts with the seed it was
 * made with, so nobody has to ask whether this is the first visit.
 */
export interface DemoStore {
  /**
   * Reads the data, or changes it: `work` gets a copy of its own, and what it does to that copy is saved as one transaction
   * before the promise resolves. When `work` throws or the saving fails, the promise rejects and the stored data is as before.
   * `work` is synchronous, because a transaction does not wait for anything else.
   */
  transaction<T>(mode: 'read' | 'write', work: (data: DemoData) => T): Promise<T>;

  /** Removes everything; the next transaction starts with the seed again. */
  clear(): Promise<void>;
}
