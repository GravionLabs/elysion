import type { DemoStore } from '../store/demo-store';
import { loadScene } from '../template-scenes';
import type { BoardDocuments, DemoServices } from './http';

/** The documents of the boards in memory; the tests put the content there that a canvas would. */
export class MemoryDocuments implements BoardDocuments {
  readonly contents = new Map<string, string>();

  async copy(fromId: string, toId: string): Promise<void> {
    const content = this.contents.get(fromId);
    if (content !== undefined) this.contents.set(toId, content);
  }

  async remove(boardId: string): Promise<void> {
    this.contents.delete(boardId);
  }
}

/** The services of the demo backend for a test. A picture that is drawn is the text of its scene. */
export const testServices = (store: DemoStore, more: Partial<DemoServices> = {}): DemoServices => ({
  store,
  documents: new MemoryDocuments(),
  scenes: loadScene,
  drawScene: async (scene) => new Blob([scene], { type: 'image/png' }),
  language: 'en',
  ...more,
});
