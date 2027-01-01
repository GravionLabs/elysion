import { useSyncExternalStore } from 'react';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { toScreen } from '../connection-points';
import type { SceneStore } from '../scene-store';
import { currentView } from './VoteBadges';

/** Screen pixels from an element's box to the outer edge of its frame: a gap of 4 and the 4 of the line (voting.css). */
export const FRAME_OUTSET = 8;

export interface VotingFramesProps {
  apiRef: { readonly current: ExcalidrawImperativeAPI | null };
  /** Tells that the scene or the view changed. */
  store: SceneStore;
  /** The elements the open voting is limited to, as the server told them; `null` for no frames. */
  elementIds: readonly string[] | null;
}

/**
 * The bold frames around the elements an open voting is limited to (docs/specs/frontend.md, "Vote mode"). Sized in screen
 * pixels, so they are as bold at every zoom, and turned with the element. A layer of our own like the badges: no part of
 * the scene, so not synced, not undoable and not exported. An element that is gone has no frame.
 */
export function VotingFrames({ apiRef, store, elementIds }: VotingFramesProps) {
  useSyncExternalStore(store.subscribe, store.get);
  const api = apiRef.current;
  if (!api || !elementIds) return null;
  const view = currentView(api);
  const listed = new Set(elementIds);
  return (
    <div className="elysion-voting-frames" aria-hidden="true">
      {api
        .getSceneElements()
        .filter((element) => listed.has(element.id))
        .map((element) => {
          const at = toScreen(element, view);
          return (
            <div
              key={element.id}
              className="elysion-voting-frame"
              data-voting-frame={element.id}
              style={{
                left: at.x - FRAME_OUTSET,
                top: at.y - FRAME_OUTSET,
                width: element.width * view.zoom + 2 * FRAME_OUTSET,
                height: element.height * view.zoom + 2 * FRAME_OUTSET,
                transform: `rotate(${element.angle}rad)`,
              }}
            />
          );
        })}
    </div>
  );
}
