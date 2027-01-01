import { useSyncExternalStore, type KeyboardEvent, type MouseEvent } from 'react';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { colorName, useI18n } from '../i18n';
import type { SceneStore } from '../scene-store';
import { STICKY_COLORS, type StickyColor } from '../sticky-note';
import { StickyIcon } from '../Toolbar';
import { barPosition, selectedNotes, sharedColor } from './sticky-selection';

export interface StickyBarProps {
  apiRef: { readonly current: ExcalidrawImperativeAPI | null };
  /** The canvas root: Escape gives the keyboard back to the canvas in it. */
  rootRef: { readonly current: HTMLElement | null };
  /** Tells that the scene, the selection or the view changed. */
  store: SceneStore;
  /** The theme of the canvas: the colors are shown as they are seen in it. */
  theme: 'light' | 'dark';
  onColor: (color: StickyColor) => void;
  onMore: () => void;
}

/** The buttons take no focus from the canvas with the mouse, so that Ctrl+Z after a click still undoes. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/**
 * The small bar of selected sticky notes (docs/specs/frontend.md, "The bar of a selected note"): the eight note colors
 * and "More options", next to the selection. It only shows and reports; `CanvasApp` changes the scene.
 */
export function StickyBar({ apiRef, rootRef, store, theme, onColor, onMore }: StickyBarProps) {
  // Re-render whenever Excalidraw reports a change of the scene, the selection or the view.
  useSyncExternalStore(store.subscribe, store.get);
  const { t } = useI18n();

  const api = apiRef.current;
  if (!api) return null;
  const state = api.getAppState();
  if (
    state.selectedElementsAreBeingDragged ||
    // `resizingElement` is set for one selected element only; several of them set `isResizing`.
    state.resizingElement ||
    state.isResizing ||
    state.isRotating ||
    state.editingTextElement ||
    state.newElement
  )
    return null;
  const notes = selectedNotes(api.getSceneElements(), state.selectedElementIds);
  if (!notes) return null;
  const shared = sharedColor(notes);
  const position = barPosition(
    notes,
    { scrollX: state.scrollX, scrollY: state.scrollY, zoom: state.zoom.value },
    state,
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      rootRef.current?.querySelector<HTMLElement>('.excalidraw')?.focus({ preventScroll: true });
      return;
    }
    const buttons = [...event.currentTarget.querySelectorAll('button')];
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    const next = {
      ArrowRight: (index + 1) % buttons.length,
      ArrowLeft: (index - 1 + buttons.length) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons[next]?.focus();
  };

  return (
    <div
      className="elysion-sticky-bar"
      role="toolbar"
      aria-label={t.stickyBar}
      style={position}
      onKeyDown={onKeyDown}
    >
      {STICKY_COLORS.map((color) => (
        <button
          key={color.name}
          type="button"
          className="elysion-sticky__swatch"
          aria-label={colorName(t, color.name)}
          title={colorName(t, color.name)}
          aria-pressed={color === shared}
          onMouseDown={keepFocus}
          onClick={() => onColor(color)}
        >
          <StickyIcon color={color} theme={theme} />
        </button>
      ))}
      <span className="elysion-toolbar__divider" aria-hidden="true" />
      <button
        type="button"
        className="elysion-icon-button elysion-sticky-bar__more"
        aria-label={t.stickyBarMore}
        title={t.stickyBarMore}
        onMouseDown={keepFocus}
        onClick={onMore}
      >
        <span aria-hidden="true">⋯</span>
      </button>
    </div>
  );
}
