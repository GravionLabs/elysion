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
   * The scroll the view was last seen at and those set since, oldest first. `updateScene` only asks React for a new state:
   * for a frame or more `getAppState` can still give an earlier one of these, which is not somebody else's view.
   */
  #sent: number[] = [];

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
    this.#stop();
    this.#left = left;
    let run: { from: number; to: number; zoom: number; began: number; done: boolean } | null = null;
    const step = () => {
      const now = performance.now();
      const state = api.getAppState();
      if (!run) {
        if (now < this.#heldUntil) {
          this.#frame = requestAnimationFrame(step);
          return;
        }
        const from = this.#latest(state.scrollX);
        const to = shiftedScrollX({ scrollX: from, zoom: state.zoom.value }, left);
        run = { from, to, zoom: state.zoom.value, began: now, done: false };
      } else if (!this.#isOwn(state.scrollX) || state.zoom.value !== run.zoom) {
        // Somebody else set the view meanwhile (the person pans or zooms, a jump): that one holds.
        this.cancel();
        return;
      }
      if (run.done) {
        // The run ends once the view shows its last value: until then a new shift has to know what is still to come.
        if (state.scrollX === this.#sent.at(-1)) this.cancel();
        else this.#frame = requestAnimationFrame(step);
        return;
      }
      const progress = animate ? Math.min(1, (now - run.began) / GLIDE_MS) : 1;
      const scrollX =
        progress === 1 ? run.to : run.from + (run.to - run.from) * (1 - (1 - progress) ** 3);
      this.#left = left * (1 - progress) ** 3;
      run.done = progress === 1;
      this.#sent.push(scrollX);
      api.updateScene({ appState: { scrollX }, captureUpdate: CaptureUpdateAction.NEVER });
      this.#frame = requestAnimationFrame(step);
    };
    if (!animate && performance.now() >= this.#heldUntil) step();
    else this.#frame = requestAnimationFrame(step);
  }

  /** Ends a running shift where it is: the view is the person's or about to be set as a whole. */
  cancel(): void {
    this.#stop();
    this.#left = 0;
    this.#sent = [];
  }

  #stop(): void {
    if (this.#frame !== null) cancelAnimationFrame(this.#frame);
    this.#frame = null;
  }

  /** Whether the view shows a value of this shift; what was set before it cannot come back and is forgotten. */
  #isOwn(scrollX: number): boolean {
    const at = this.#sent.indexOf(scrollX);
    if (at === -1) return false;
    this.#sent.splice(0, at);
    return true;
  }

  /** Where the view is going to be: the last value set while the state is still behind, else what the state says. */
  #latest(scrollX: number): number {
    if (!this.#isOwn(scrollX)) this.#sent = [scrollX];
    return this.#sent.at(-1) ?? scrollX;
  }
}
