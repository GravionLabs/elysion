import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { toScene } from '../connection-points';
import type { ScenePoint } from '../connector';
import type { SceneStore } from '../scene-store';
import { STAMP_FONT_SIZE, type Stamp } from '../stamp';
import { stampPointer, type PointerFacts, type Press } from './stamp-mode';

export interface StampLayerProps {
  apiRef: { readonly current: ExcalidrawImperativeAPI | null };
  /** The canvas root: pointer positions are relative to it, and presses are listened for on it. */
  rootRef: { readonly current: HTMLElement | null };
  store: SceneStore;
  stamp: Stamp;
  /** A stamp is to be put at this place of the board. */
  onPlace: (center: ScenePoint) => void;
  onEnd: () => void;
}

/** Where a key belongs to somebody else: a text, an open menu or a dialog. */
const NOT_THE_CANVAS =
  'input, textarea, select, [contenteditable="true"], [role="menu"], [role="dialog"]';
/** What Enter presses itself. */
const PRESSED_BY_ENTER = 'button, a, summary';

/**
 * Stamping on the canvas; mounted only while it is on. It listens and never takes a pointer event, so Excalidraw still moves
 * and zooms the view with two fingers, the wheel and the space key. Under its stamp tool a press does nothing else.
 */
export function StampLayer({ apiRef, rootRef, store, stamp, onPlace, onEnd }: StampLayerProps) {
  useSyncExternalStore(store.subscribe, store.get); // the zoom is the size of the stamp at the mouse
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null);
  const latest = useRef({ onPlace, onEnd });
  latest.current = { onPlace, onEnd };

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let press: Press = null;
    let space = false;
    const inRoot = (event: { clientX: number; clientY: number }) => {
      const box = root.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };
    /** Puts a stamp at a position inside the canvas, in screen pixels. */
    const placeAt = (position: { x: number; y: number }) => {
      const state = apiRef.current?.getAppState();
      // A long press of a finger opened the context menu: it was no tap.
      if (!state || state.contextMenu) return;
      const { scrollX, scrollY, zoom } = state;
      latest.current.onPlace(toScene(position, { scrollX, scrollY, zoom: zoom.value }));
    };
    const take = (type: PointerFacts['type'], event: PointerEvent) => {
      const next = stampPointer(press, {
        type,
        id: event.pointerId,
        ...inRoot(event),
        button: event.button,
        primary: event.isPrimary,
        space,
      });
      press = next.press;
      if (next.place) placeAt(next.place);
    };
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof HTMLCanvasElement) take('down', event);
    };
    const onMove = (event: PointerEvent) => {
      take('move', event);
      const over = event.pointerType === 'mouse' && event.target instanceof HTMLCanvasElement;
      setMouse(over && root.contains(event.target) ? inRoot(event) : null);
    };
    const onLeave = () => setMouse(null);
    const onUp = (event: PointerEvent) => take('up', event);
    const onCancel = (event: PointerEvent) => take('cancel', event);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Space') space = true;
      if (event.key !== 'Escape' && event.key !== 'Enter') return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || (target !== document.body && !root.contains(target))) return;
      if (event.isComposing || target.closest(NOT_THE_CANVAS)) return;
      if (event.key === 'Escape') {
        latest.current.onEnd();
        return;
      }
      if (target.closest(PRESSED_BY_ENTER)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      event.stopPropagation();
      const state = apiRef.current?.getAppState();
      if (state && !event.repeat) placeAt({ x: state.width / 2, y: state.height / 2 });
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') space = false;
    };
    const onBlur = () => {
      press = null;
      space = false;
    };
    const stop = new AbortController();
    // In the capture phase: Excalidraw stops some of these events.
    const options = { capture: true, signal: stop.signal };
    root.addEventListener('pointerdown', onDown, options);
    root.addEventListener('pointerleave', onLeave, { signal: stop.signal });
    window.addEventListener('pointermove', onMove, options);
    window.addEventListener('pointerup', onUp, options);
    window.addEventListener('pointercancel', onCancel, options);
    window.addEventListener('keydown', onKeyDown, options);
    window.addEventListener('keyup', onKeyUp, options);
    window.addEventListener('blur', onBlur, { signal: stop.signal });
    return () => stop.abort();
  }, [apiRef, rootRef]);

  if (!mouse) return null;
  const zoom = store.get()?.zoom ?? 1;
  return (
    <div className="elysion-stamp-layer" aria-hidden="true">
      <span
        className="elysion-stamp-layer__stamp"
        data-testid="elysion-stamp-preview"
        style={{ left: mouse.x, top: mouse.y, fontSize: STAMP_FONT_SIZE * zoom }}
      >
        {stamp.emoji}
      </span>
    </div>
  );
}
