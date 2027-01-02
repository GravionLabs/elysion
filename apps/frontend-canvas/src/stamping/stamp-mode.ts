/**
 * The rules of stamping (docs/specs/frontend.md, "Stamps"). Pure: states and facts come in, decisions come out.
 *
 * Stamping is a custom tool of Excalidraw and not a state beside its tools, so at most one of the two is active, whatever
 * switches the tool (our toolbar, a key, Excalidraw itself).
 */
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState } from '@excalidraw/excalidraw/types';
import { containsPoint } from '../connection-points';
import type { ScenePoint } from '../connector';
import { createStamp, type Stamp } from '../stamp';

type ActiveTool = AppState['activeTool'];

/** Locked, because Excalidraw goes back to the selection after one press with a tool that is not. */
export const STAMP_TOOL = { type: 'custom', customType: 'elysion-stamp', locked: true } as const;

export const isStampTool = (tool: Pick<ActiveTool, 'type' | 'customType'> | null): boolean =>
  tool?.type === STAMP_TOOL.type && tool.customType === STAMP_TOOL.customType;

/**
 * The tool that replaced the stamp, without what it took over from it: the lock, and the way back (the eraser returns to the
 * tool before it, which would start stamping again).
 */
export function toolAfterStamping(tool: ActiveTool, lockedBefore: boolean): ActiveTool {
  return {
    ...tool,
    locked: lockedBefore,
    lastActiveTool: isStampTool(tool.lastActiveTool) ? null : tool.lastActiveTool,
  };
}

/** A press that moves further than this (screen pixels) is a drag and puts no stamp. */
export const CLICK_TOLERANCE = 10;

/** The press that may become a stamp, `null` when there is none. */
export type Press = { readonly id: number; readonly x: number; readonly y: number } | null;

export interface PointerFacts {
  readonly type: 'down' | 'move' | 'up' | 'cancel';
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly button: number;
  /** The first finger, or the mouse or pen; a further finger is not. */
  readonly primary: boolean;
  /** The space key is held: the press moves the view. */
  readonly space: boolean;
}

/** What a pointer event means while stamping: the press that goes on, and the place of a stamp when it was a click. */
export function stampPointer(
  press: Press,
  event: PointerFacts,
): { press: Press; place: { x: number; y: number } | null } {
  if (event.type === 'down') {
    // A second finger makes it a gesture of the view, and so do the space key and the other buttons.
    const starts = event.primary && event.button === 0 && !event.space;
    return { press: starts ? { id: event.id, x: event.x, y: event.y } : null, place: null };
  }
  if (!press || event.id !== press.id) return { press, place: null };
  if (event.type === 'cancel') return { press: null, place: null };
  const dragged = Math.hypot(event.x - press.x, event.y - press.y) > CLICK_TOLERANCE;
  if (event.type === 'move') return { press: dragged ? null : press, place: null };
  return { press: null, place: dragged ? null : { x: press.x, y: press.y } };
}

/** The frame on top at a place: what is put there belongs to it, as Excalidraw does it for a text drawn there. */
function frameAt(elements: readonly ExcalidrawElement[], point: ScenePoint): string | null {
  const frames = elements.filter(
    (element) => !element.isDeleted && element.type === 'frame' && containsPoint(element, point),
  );
  return frames.at(-1)?.id ?? null;
}

/** The elements of the board with a stamp on top of them, its center at `center`. */
export function withStamp(
  elements: readonly ExcalidrawElement[],
  stamp: Stamp,
  center: ScenePoint,
): readonly ExcalidrawElement[] {
  return [...elements, { ...createStamp(stamp, center), frameId: frameAt(elements, center) }];
}
