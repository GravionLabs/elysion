import { useSyncExternalStore, type KeyboardEvent, type MouseEvent } from 'react';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { colorName, useI18n } from '../i18n';
import type { SceneStore } from '../scene-store';
import { STICKY_COLORS, type StickyColor } from '../sticky-note';
import { Icon, StickyIcon } from '../Toolbar';
import {
  TEXT_SIZES,
  barPosition,
  selectedNotes,
  sharedColor,
  sharedTextSize,
  type TextSize,
} from './sticky-selection';

export interface StickyBarProps {
  apiRef: { readonly current: ExcalidrawImperativeAPI | null };
  /** The canvas root: Escape gives the keyboard back to the canvas in it. */
  rootRef: { readonly current: HTMLElement | null };
  /** Tells that the scene, the selection or the view changed. */
  store: SceneStore;
  /** The theme of the canvas: the colors are shown as they are seen in it. */
  theme: 'light' | 'dark';
  onColor: (color: StickyColor) => void;
  onTextSize: (size: TextSize) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMore: () => void;
}

/** The buttons take no focus from the canvas with the mouse, so that Ctrl+Z after a click still undoes. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/**
 * The small bar of selected sticky notes (docs/specs/frontend.md, "The bar of a selected note"): the eight note colors
 * and below them the text sizes, Duplicate, Delete and "More options", next to the selection. It only shows and reports; `CanvasApp` changes the scene.
 */
export function StickyBar({
  apiRef,
  rootRef,
  store,
  theme,
  onColor,
  onTextSize,
  onDuplicate,
  onDelete,
  onMore,
}: StickyBarProps) {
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
  const elements = api.getSceneElements();
  const notes = selectedNotes(elements, state.selectedElementIds);
  if (!notes) return null;
  const shared = sharedColor(notes);
  const sharedSize = sharedTextSize(notes, elements);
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
      <div className="elysion-sticky-bar__row">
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
      </div>
      <div className="elysion-sticky-bar__row">
        {TEXT_SIZES.map((size) => (
          <button
            key={size.name}
            type="button"
            className="elysion-icon-button elysion-sticky-bar__button elysion-sticky-bar__size"
            aria-label={t.stickyBarTextSize(size.name)}
            title={t.stickyBarTextSize(size.name)}
            aria-pressed={size === sharedSize}
            onMouseDown={keepFocus}
            onClick={() => onTextSize(size)}
          >
            <span aria-hidden="true">{size.name}</span>
          </button>
        ))}
        <span className="elysion-toolbar__divider" aria-hidden="true" />
        <button
          type="button"
          className="elysion-icon-button elysion-sticky-bar__button"
          aria-label={t.stickyBarDuplicate}
          title={t.stickyBarDuplicate}
          onMouseDown={keepFocus}
          onClick={onDuplicate}
        >
          <Icon>
            <path d="M9 9h11v11H9zM15 5V4H4v11h1" />
          </Icon>
        </button>
        <button
          type="button"
          className="elysion-icon-button elysion-sticky-bar__button"
          aria-label={t.stickyBarDelete}
          title={t.stickyBarDelete}
          onMouseDown={keepFocus}
          onClick={onDelete}
        >
          <Icon>
            <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
          </Icon>
        </button>
        <span className="elysion-toolbar__divider" aria-hidden="true" />
        <button
          type="button"
          className="elysion-icon-button elysion-sticky-bar__button"
          aria-label={t.stickyBarMore}
          title={t.stickyBarMore}
          onMouseDown={keepFocus}
          onClick={onMore}
        >
          <span aria-hidden="true">⋯</span>
        </button>
      </div>
    </div>
  );
}
