import { describe, expect, it } from 'vitest';
import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import type { AppState } from '@excalidraw/excalidraw/types';
import { DEFAULT_STAMP, isStamp } from '../stamp';
import {
  STAMP_TOOL,
  isStampTool,
  stampPointer,
  toolAfterStamping,
  withStamp,
  type PointerFacts,
  type Press,
} from './stamp-mode';

const event = (type: PointerFacts['type'], change: Partial<PointerFacts> = {}): PointerFacts => ({
  type,
  id: 1,
  x: 100,
  y: 100,
  button: 0,
  primary: true,
  space: false,
  ...change,
});

/** The places of the stamps that a row of pointer events makes. */
function places(...events: PointerFacts[]) {
  let press: Press = null;
  return events.flatMap((next) => {
    const result = stampPointer(press, next);
    press = result.press;
    return result.place ? [result.place] : [];
  });
}

describe('what the pointer means while stamping', () => {
  it('puts a stamp per click, where it was pressed', () => {
    expect(
      places(
        event('down'),
        event('move', { x: 103 }),
        event('up', { x: 103 }),
        event('down', { x: 200, y: 50 }),
        event('up', { x: 200, y: 50 }),
      ),
    ).toEqual([
      { x: 100, y: 100 },
      { x: 200, y: 50 },
    ]);
  });

  it.each([
    ['a drag', [event('down'), event('move', { x: 160 }), event('up', { x: 160 })]],
    ['a drag back to its start', [event('down'), event('move', { x: 160 }), event('up')]],
    ['the right button', [event('down', { button: 2 }), event('up', { button: 2 })]],
    ['the middle button', [event('down', { button: 1 }), event('up', { button: 1 })]],
    ['a press with the space key held', [event('down', { space: true }), event('up')]],
    ['a press that the browser took away', [event('down'), event('cancel'), event('up')]],
    ['a release without a press', [event('up')]],
    [
      'two fingers',
      [
        event('down'),
        event('down', { id: 2, primary: false, x: 300 }),
        event('up', { id: 2, primary: false, x: 300 }),
        event('up'),
      ],
    ],
  ])('puts none for %s', (_what, events) => {
    expect(places(...events)).toEqual([]);
  });

  it('puts one again with the tap after two fingers', () => {
    expect(
      places(
        event('down'),
        event('down', { id: 2, primary: false }),
        event('up'),
        event('up', { id: 2, primary: false }),
        event('down', { id: 3 }),
        event('up', { id: 3 }),
      ),
    ).toHaveLength(1);
  });
});

describe('the stamp tool', () => {
  const eraser = {
    type: 'eraser',
    customType: null,
    locked: true,
    fromSelection: false,
    lastActiveTool: { ...STAMP_TOOL },
  } as unknown as AppState['activeTool'];

  it('is told from the tools of Excalidraw', () => {
    expect(isStampTool(STAMP_TOOL)).toBe(true);
    expect(isStampTool(eraser)).toBe(false);
    expect(isStampTool({ type: 'custom', customType: 'other' })).toBe(false);
  });

  it('leaves neither its lock nor a way back to itself to the next tool', () => {
    expect(toolAfterStamping(eraser, false)).toMatchObject({
      type: 'eraser',
      locked: false,
      lastActiveTool: null,
    });
  });
});

describe('withStamp', () => {
  const board = convertToExcalidrawElements(
    [
      { type: 'frame', id: 'frame', x: 0, y: 0, width: 400, height: 400, children: [] },
      { type: 'rectangle', id: 'card', x: 50, y: 50, width: 100, height: 100 },
    ],
    { regenerateIds: false },
  );

  it('puts the stamp on top, bound to nothing, and changes nothing below', () => {
    const next = withStamp(board, DEFAULT_STAMP, { x: 100, y: 100 });

    expect(next.slice(0, -1)).toEqual(board);
    expect(isStamp(next.at(-1)!)).toBe(true);
    expect(next.at(-1)).toMatchObject({ containerId: null, frameId: 'frame' });
  });

  it('gives it no frame beside one, or on one that was deleted', () => {
    expect(withStamp(board, DEFAULT_STAMP, { x: 900, y: 100 }).at(-1)?.frameId).toBeNull();
    const deleted = board.map((element) => ({ ...element, isDeleted: true }));
    expect(withStamp(deleted, DEFAULT_STAMP, { x: 100, y: 100 }).at(-1)?.frameId).toBeNull();
  });
});
