import { Service, inject } from '@angular/core';
import { CANVAS_ELEMENT_SRC, CanvasElementLoader } from '../app/board/canvas-element-loader';

/** What the canvas element offers without a board (see `TemplatePreviews`). */
interface ScenePreviewer {
  previewScene?(scene: string): Promise<Blob | null>;
}

/** Draws the picture of a card with the canvas element, which is loaded for it. */
@Service()
export class CanvasPictures {
  readonly #loader = inject(CanvasElementLoader);
  readonly #src = inject(CANVAS_ELEMENT_SRC);

  async draw(scene: string): Promise<Blob | null> {
    await this.#loader.load(this.#src);
    const element = customElements.get('elysion-canvas') as ScenePreviewer | undefined;
    return (await element?.previewScene?.(scene)) ?? null;
  }
}
