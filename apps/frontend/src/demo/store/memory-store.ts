import type { DemoData } from './demo-data';
import type { DemoStore, FileChange, StoredFile } from './demo-store';

/** Keeps the data until the page is closed: for unit tests and for a browser that blocks storage. */
export class MemoryStore implements DemoStore {
  #data: DemoData | null = null;
  readonly #files = new Map<string, StoredFile>();

  constructor(private readonly seed: () => DemoData) {}

  // `async`, so that what `work` throws is a rejection, as with the IndexedDB store.
  async transaction<T>(
    mode: 'read' | 'write',
    work: (data: DemoData, files: FileChange[]) => T,
  ): Promise<T> {
    this.#data ??= this.seed();
    const draft = structuredClone(this.#data);
    const changes: FileChange[] = [];
    const result = work(draft, changes);
    if (mode === 'write') {
      this.#data = structuredClone(draft);
      changes.forEach((change) => this.#apply(change));
    }
    return result;
  }

  async file(key: string): Promise<StoredFile | null> {
    return this.#files.get(key) ?? null;
  }

  async clear(): Promise<void> {
    this.#data = null;
    this.#files.clear();
  }

  #apply(change: FileChange): void {
    if (change.kind === 'put') this.#files.set(change.key, change.file);
    else if (change.kind === 'remove') this.#files.delete(change.key);
    else {
      const file = this.#files.get(change.key);
      if (file) this.#files.set(change.to, file);
    }
  }
}
