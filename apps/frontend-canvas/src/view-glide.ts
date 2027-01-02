import { CaptureUpdateAction } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { shiftedScrollX } from './zoom';

export const GLIDE_MS = 200;

/** How long Excalidraw animates a scroll to some content, with a margin. */
const HOLD_MS = 550;

/**
 * Moves the view sideways when a panel opens or closes (#1423): only the scroll, so no element changes, no undo step and
 * nothing in the board. Excalidraw animates a scroll only to elements, hence the own animation.
 */
export class ViewGlide {
  #frame: number | null = null;
  /** The screen pixels of covered width the view has still to be shifted for. */
  #left = 0;
  #heldUntil = 0;

  /**
   * Excalidraw has just begun to animate the view. It sets the whole view in every frame and would undo a shift made
   * meanwhile, so a shift waits for its end.
   */
  hold(): void {
    this.#heldUntil = performance.now() + HOLD_MS;
  }

  /** Shifts the view for a change of `delta` screen pixels in the covered width; on top of a running shift. */
  move(api: ExcalidrawImperativeAPI, delta: number, animate: boolean): void {
    const left = this.#left + delta;
    this.cancel();
    const show = (scrollX: number) =>
      api.updateScene({ appState: { scrollX }, captureUpdate: CaptureUpdateAction.NEVER });
    const { scrollX, zoom } = api.getAppState();
    if (!animate && performance.now() >= this.#heldUntil) {
      show(shiftedScrollX({ scrollX, zoom: zoom.value }, left));
      return;
    }
    this.#left = left;
    let run: { from: number; to: number; shown: number; zoom: number; began: number } | null = null;
    const step = () => {
      const now = performance.now();
      const state = api.getAppState();
      if (!run) {
        if (now < this.#heldUntil) {
          this.#frame = requestAnimationFrame(step);
          return;
        }
        const from = state.scrollX;
        const to = shiftedScrollX({ scrollX: from, zoom: state.zoom.value }, left);
        run = { from, to, shown: from, zoom: state.zoom.value, began: now };
      } else if (state.scrollX !== run.shown || state.zoom.value !== run.zoom) {
        // Somebody else set the view meanwhile (the person pans or zooms, a jump): that one holds.
        this.cancel();
        return;
      }
      const progress = animate ? Math.min(1, (now - run.began) / GLIDE_MS) : 1;
      run.shown =
        progress === 1 ? run.to : run.from + (run.to - run.from) * (1 - (1 - progress) ** 3);
      this.#left = left * (1 - progress) ** 3;
      show(run.shown);
      if (progress === 1) this.cancel();
      else this.#frame = requestAnimationFrame(step);
    };
    this.#frame = requestAnimationFrame(step);
  }

  cancel(): void {
    if (this.#frame !== null) cancelAnimationFrame(this.#frame);
    this.#frame = null;
    this.#left = 0;
  }
}
