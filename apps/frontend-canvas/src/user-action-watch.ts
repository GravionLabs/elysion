import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import {
  sceneBefore,
  takeOver,
  userActions,
  type ActionView,
  type SceneBefore,
  type UserActionKind,
} from './user-action';

/** How long after the pointer or the key was released Excalidraw has surely taken the action in. */
const RELEASED_MS = 100;
/** A wheel has no end: the action is over when it rests this long. */
const WHEEL_REST_MS = 250;
/** A held key repeats sooner than this; a key whose release never comes (a shortcut of macOS) ends here. */
const KEY_HELD_MS = 1000;
/** How long Excalidraw animates a scroll to some content (500 ms), with a margin. */
export const VIEW_ANIMATION_MS = 600;

/** Parts of the canvas where a press is not an action on the board: the side panels, dialogs and the library. */
const NOT_THE_BOARD = 'aside, [role="dialog"], .sidebar';
/** Excalidraw's own undo and redo, which its compact layout shows. */
const HISTORY_BUTTONS = '[data-testid="button-undo"], [data-testid="button-redo"]';
const MODIFIERS: ReadonlySet<string> = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta']);

export interface UserActionWatchDeps {
  /** The live elements and the view as they are now; `null` while there is no canvas. */
  scene: () => { elements: readonly ExcalidrawElement[]; view: ActionView } | null;
  /** Whether a key goes into text rather than to the canvas. */
  isTextEntry: (event: KeyboardEvent) => boolean;
  send: (kind: UserActionKind) => void;
}

/** Undo and redo, recognized by the character or the place of the key, as Excalidraw does. */
const isHistoryKey = (event: KeyboardEvent) =>
  (event.ctrlKey || event.metaKey) &&
  (['z', 'y'].includes(event.key.toLowerCase()) || ['KeyZ', 'KeyY'].includes(event.code));

const isOffBoard = (event: Event) =>
  event.target instanceof Element && event.target.closest(NOT_THE_BOARD) !== null;

/**
 * Finds the beginning and the end of each pointer, key and wheel action on the canvas and sends what it was, once. The
 * scene is read at the beginning and at the end only, so a drag costs nothing per frame. What happens without an action
 * (the first sync, other people, the host) is not looked at; what others do during one is taken into its state before.
 */
export class UserActionWatch {
  readonly #deps: UserActionWatchDeps;
  readonly #pointers = new Set<number>();
  #before: SceneBefore | null = null;
  #wheeling = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Until then the view may still move by itself: an action that begins earlier is not asked about it. */
  #viewMovesUntil = 0;

  constructor(deps: UserActionWatchDeps) {
    this.#deps = deps;
  }

  /** Listens on the canvas, and on the window for keys and for releases outside of it. Returns the clean-up. */
  listen(root: HTMLElement): () => void {
    const stop = new AbortController();
    const options = { capture: true, passive: true, signal: stop.signal };
    root.addEventListener('pointerdown', this.#onPointerDown, options);
    root.addEventListener('click', this.#onClick, options);
    root.addEventListener('wheel', this.#onWheel, options);
    // Safari's pinch on a trackpad.
    root.addEventListener('gesturestart', this.#onWheel, options);
    root.addEventListener('gesturechange', this.#onWheel, options);
    window.addEventListener('pointerup', this.#onPointerEnd, options);
    window.addEventListener('pointercancel', this.#onPointerEnd, options);
    window.addEventListener('keydown', this.#onKeyDown, options);
    window.addEventListener('keyup', this.#onKeyUp, options);
    window.addEventListener('blur', this.#onBlur, { signal: stop.signal });
    return () => {
      stop.abort();
      this.#pointers.clear();
      this.#drop();
    };
  }

  /** These elements were changed by somebody else. */
  takenOver(elements: readonly ExcalidrawElement[]): void {
    if (this.#before) takeOver(this.#before, elements);
  }

  /** The scene was replaced or extended as a whole (an import): what it is now is where a running action starts. */
  sceneReplaced(): void {
    if (!this.#before) return;
    this.#before = this.#read();
    this.viewTaken();
  }

  /**
   * Something else than the person's hand set the view: to `view`, or to one not known here, for which it may take
   * `animationMs`.
   */
  viewTaken(view: ActionView | null = null, animationMs = 0): void {
    if (this.#before) this.#before.view = view;
    this.#viewMovesUntil = Math.max(this.#viewMovesUntil, Date.now() + animationMs);
  }

  /** The running action moves the view with an animation: it ends with it. */
  viewAnimates(): void {
    this.#viewMovesUntil = Date.now() + VIEW_ANIMATION_MS;
    if (this.#before && this.#pointers.size === 0) this.#endIn(VIEW_ANIMATION_MS);
  }

  #onPointerDown = (event: PointerEvent): void => {
    if (isOffBoard(event)) return;
    if (this.#pointers.size === 0) this.#end();
    this.#pointers.add(event.pointerId);
    this.#begin();
    clearTimeout(this.#timer);
  };

  #onPointerEnd = (event: PointerEvent): void => {
    if (this.#pointers.delete(event.pointerId) && this.#pointers.size === 0)
      this.#endIn(RELEASED_MS);
  };

  /** A button pressed with the keyboard or a screen reader has no pointer; after a pointer this is the same action. */
  #onClick = (event: MouseEvent): void => {
    if (isOffBoard(event) || this.#pointers.size > 0) return;
    if (event.target instanceof Element && event.target.closest(HISTORY_BUTTONS)) {
      this.#end();
      return;
    }
    this.#begin();
    this.#endIn(RELEASED_MS);
  };

  #onWheel = (event: Event): void => {
    if (isOffBoard(event) || this.#pointers.size > 0) return;
    if (!this.#wheeling) this.#end();
    this.#begin();
    this.#wheeling = true;
    this.#endIn(WHEEL_REST_MS);
  };

  #onKeyDown = (event: KeyboardEvent): void => {
    if (MODIFIERS.has(event.key) || isOffBoard(event) || this.#deps.isTextEntry(event)) return;
    if (isHistoryKey(event)) {
      // What was done before counts, what undo and redo do does not.
      this.#end();
      return;
    }
    if (this.#pointers.size > 0) return; // a key during a drag belongs to it
    if (!event.repeat) this.#end();
    this.#begin();
    this.#endIn(KEY_HELD_MS);
  };

  #onKeyUp = (): void => {
    if (this.#before && !this.#wheeling && this.#pointers.size === 0) this.#endIn(RELEASED_MS);
  };

  #onBlur = (): void => {
    this.#pointers.clear();
    if (this.#before) this.#endIn(RELEASED_MS);
  };

  #read(): SceneBefore | null {
    const scene = this.#deps.scene();
    return scene && sceneBefore(scene.elements, scene.view);
  }

  #begin(): void {
    if (this.#before) return;
    this.#before = this.#read();
    if (this.#before && Date.now() < this.#viewMovesUntil) this.#before.view = null;
  }

  #endIn(ms: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(
      () => this.#end(),
      Math.max(ms, this.#before?.view ? this.#viewMovesUntil - Date.now() : 0),
    );
  }

  #end(): void {
    const before = this.#before;
    this.#drop();
    const scene = before && this.#deps.scene();
    if (!scene) return;
    for (const kind of userActions(before, scene.elements, scene.view)) this.#deps.send(kind);
  }

  #drop(): void {
    clearTimeout(this.#timer);
    this.#before = null;
    this.#wheeling = false;
  }
}
