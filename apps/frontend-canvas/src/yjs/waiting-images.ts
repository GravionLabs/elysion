import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { BinaryFileData } from '@excalidraw/excalidraw/types';

/** Where the bytes live on the device, per board. Every method may reject; the board works on without it. */
export interface ImageStorage {
  /** The ids of the files kept for the board. */
  list(boardId: string): Promise<string[]>;
  get(boardId: string, fileId: string): Promise<BinaryFileData | undefined>;
  put(boardId: string, file: BinaryFileData): Promise<void>;
  remove(boardId: string, fileId: string): Promise<void>;
  close(): void;
}

/**
 * Keeps the bytes of the images that are not uploaded yet on the device (#1151), so that a reload or a closed tab does not
 * lose them. The document (and so `OfflineWork`) holds references only.
 *
 * The bytes go only when the upload is confirmed (the document lists the file) or the image was deleted from the board. An
 * image the board does not know at all keeps its bytes: the offline work that holds its element may not be applied yet,
 * or the document was rebuilt. The shell removes everything at logout (`clearOfflineStores`).
 *
 * A device that cannot store changes nothing for the board: a failure here is never reported and never thrown.
 */
export class WaitingImages {
  readonly #boardId: string;
  readonly #storage: ImageStorage;
  /** The ids that are on the device, or on their way to it, as far as this tab knows. */
  readonly #ids = new Set<string>();
  /** One access after the other, so that a removal never overtakes the write before it. */
  #queue: Promise<unknown> = Promise.resolve();
  #closed = false;

  constructor(boardId: string, storage: ImageStorage) {
    this.#boardId = boardId;
    this.#storage = storage;
  }

  /** Stores the bytes, unless they are there already. */
  async keep(file: BinaryFileData): Promise<void> {
    if (this.#closed || this.#ids.has(file.id)) return;
    this.#ids.add(file.id);
    const stored = await this.#run(async () => {
      await this.#storage.put(this.#boardId, file);
      return true;
    });
    // Not stored: the next try of the upload may ask again.
    if (!stored) this.#ids.delete(file.id);
  }

  /** Looks up what is on the device for the board: what an earlier tab left. */
  async find(): Promise<void> {
    for (const id of (await this.#run(() => this.#storage.list(this.#boardId))) ?? []) {
      this.#ids.add(id);
    }
  }

  /**
   * Compares what is kept with the board: removes the bytes that are not needed any more and returns the ids of the
   * images that the board shows and that still have to be uploaded.
   */
  review(
    elements: () => readonly OrderedExcalidrawElement[],
    isUploaded: (fileId: string) => boolean,
  ): string[] {
    if (this.#ids.size === 0) return []; // called on every change of the scene
    const shown = new Set<string>();
    const deleted = new Set<string>();
    for (const element of elements()) {
      if (element.type !== 'image' || !element.fileId) continue;
      (element.isDeleted ? deleted : shown).add(element.fileId);
    }
    const waiting: string[] = [];
    for (const id of this.#ids) {
      if (isUploaded(id) || (deleted.has(id) && !shown.has(id))) this.#remove(id);
      else if (shown.has(id)) waiting.push(id);
    }
    return waiting;
  }

  /** The bytes of an image; `undefined` when they are not there or cannot be read. */
  async read(fileId: string): Promise<BinaryFileData | undefined> {
    const file = await this.#run(() => this.#storage.get(this.#boardId, fileId));
    // Not asked for again with every change of the scene; the next `find` brings it back if it is there.
    if (!file) this.#ids.delete(fileId);
    return file;
  }

  /** The canvas is taken down: what is stored stays, nothing more is stored. */
  destroy(): void {
    void this.#run(async () => this.#storage.close());
    this.#closed = true;
  }

  #remove(fileId: string): void {
    this.#ids.delete(fileId);
    void this.#run(() => this.#storage.remove(this.#boardId, fileId));
  }

  /** Runs an access after those before it; `undefined` when it failed or the canvas is gone. */
  #run<T>(access: () => Promise<T>): Promise<T | undefined> {
    if (this.#closed) return Promise.resolve(undefined);
    const previous = this.#queue;
    const result = (async () => {
      await previous;
      try {
        return await access();
      } catch {
        return undefined; // blocked or full storage: the image lives as long as the tab
      }
    })();
    this.#queue = result;
    return result;
  }
}
