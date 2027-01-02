import type { DemoData } from './demo-data';
import type { DemoStore } from './demo-store';

/** Keeps the data until the page is closed: for unit tests and for a browser that blocks storage. */
export class MemoryStore implements DemoStore {
  #data: DemoData | null = null;

  constructor(private readonly seed: () => DemoData) {}

  // `async`, so that what `work` throws is a rejection, as with the IndexedDB store.
  async transaction<T>(mode: 'read' | 'write', work: (data: DemoData) => T): Promise<T> {
    this.#data ??= this.seed();
    const draft = structuredClone(this.#data);
    const result = work(draft);
    if (mode === 'write') this.#data = structuredClone(draft);
    return result;
  }

  async clear(): Promise<void> {
    this.#data = null;
  }
}
