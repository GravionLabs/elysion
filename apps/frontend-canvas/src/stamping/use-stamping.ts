import { useEffect, useRef, useState } from 'react';
import { CaptureUpdateAction } from '@excalidraw/excalidraw';
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { readStamp, writeStamp } from '../canvas-settings';
import type { ScenePoint } from '../connector';
import type { Stamp } from '../stamp';
import { STAMP_TOOL, isStampTool, toolAfterStamping, withStamp } from './stamp-mode';

export interface StampingOptions {
  apiRef: { readonly current: ExcalidrawImperativeAPI | null };
  rootRef: { readonly current: HTMLElement | null };
  /** Whether stamping may go on as of this render: the right to edit, and no other mode of the canvas. */
  allowed: boolean;
  /** Whether the elements can be changed right now, asked before every change. */
  mayEdit: () => boolean;
}

export interface Stamping {
  /** The stamp used last in this browser. */
  stamp: Stamp;
  active: boolean;
  /** Starts stamping with a stamp, or goes on with it. */
  start: (stamp: Stamp) => void;
  end: () => void;
  place: (center: ScenePoint) => void;
  /** To be told Excalidraw's tool at every change of its state: the mode is that tool. */
  toolChanged: (tool: AppState['activeTool']) => void;
}

/** Connects the rules of stamping (stamp-mode.ts) with Excalidraw and the browser's storage. */
export function useStamping({ apiRef, rootRef, allowed, mayEdit }: StampingOptions): Stamping {
  const [stamp, setStamp] = useState<Stamp>(readStamp);
  const [toolActive, setToolActive] = useState(false);
  const wasActive = useRef(false);
  const lockedBefore = useRef(false);

  const start = (next: Stamp) => {
    const api = apiRef.current;
    if (!api || !mayEdit()) return;
    setStamp(next);
    writeStamp(next);
    const { activeTool } = api.getAppState();
    if (!isStampTool(activeTool)) {
      lockedBefore.current = activeTool.locked;
      api.setActiveTool(STAMP_TOOL);
    }
    // Enter and Escape are for the canvas now, not for the button that was pressed.
    rootRef.current?.querySelector<HTMLElement>('.excalidraw')?.focus({ preventScroll: true });
  };

  const end = () => {
    const api = apiRef.current;
    if (api && isStampTool(api.getAppState().activeTool)) api.setActiveTool({ type: 'selection' });
  };

  const place = (center: ScenePoint) => {
    const api = apiRef.current;
    if (!api || !mayEdit()) return;
    api.updateScene({
      elements: withStamp(api.getSceneElementsIncludingDeleted(), stamp, center),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  const toolChanged = (tool: AppState['activeTool']) => {
    const active = isStampTool(tool);
    if (active === wasActive.current) return;
    wasActive.current = active;
    setToolActive(active);
    if (!active) {
      apiRef.current?.updateScene({
        appState: { activeTool: toolAfterStamping(tool, lockedBefore.current) },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    }
  };

  const endRef = useRef(end);
  endRef.current = end;
  useEffect(() => {
    if (toolActive && !allowed) endRef.current();
  }, [toolActive, allowed]);

  return { stamp, active: toolActive && allowed, start, end, place, toolChanged };
}
