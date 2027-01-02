import { describe, expect, it, vi } from 'vitest';
import {
  MAX_ZOOM,
  MIN_FREE_WIDTH,
  MIN_ZOOM,
  OPEN_VIEWPORT_FACTOR,
  clampZoom,
  coveredWidth,
  fitOnOpen,
  shiftedScrollX,
  zoomAbout,
  type View,
} from './zoom';

const view: View = { scrollX: 100, scrollY: -50, zoom: 1, width: 800, height: 600 };

/** The scene point in the middle of the canvas. */
const centerOf = (v: Pick<View, 'scrollX' | 'scrollY' | 'zoom' | 'width' | 'height'>) => ({
  x: v.width / 2 / v.zoom - v.scrollX,
  y: v.height / 2 / v.zoom - v.scrollY,
});

describe('clampZoom', () => {
  it('rounds to two decimals, like Excalidraw', () => {
    expect(clampZoom(1.2345)).toBe(1.23);
    expect(clampZoom(0.1 + 0.2)).toBe(0.3);
  });

  it('keeps the zoom between 10% and 3000%', () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
    expect(clampZoom(500)).toBe(MAX_ZOOM);
  });
});

describe('zoomAbout', () => {
  it('keeps the scene point in the middle of the canvas where it is', () => {
    for (const next of [0.5, 1.1, 2, 7.5]) {
      const result = zoomAbout(view, next);

      const before = centerOf(view);
      const after = centerOf({ ...view, ...result });
      expect(after.x).toBeCloseTo(before.x, 6);
      expect(after.y).toBeCloseTo(before.y, 6);
    }
  });

  it('returns the clamped zoom it scrolled for', () => {
    const result = zoomAbout(view, 99);

    expect(result.zoom).toBe(MAX_ZOOM);
    const after = centerOf({ ...view, ...result });
    expect(after.x).toBeCloseTo(centerOf(view).x, 6);
  });

  it('does not scroll when the zoom does not change', () => {
    expect(zoomAbout(view, 1)).toEqual({ zoom: 1, scrollX: 100, scrollY: -50 });
  });
});

describe('fitOnOpen', () => {
  const make = (elements: unknown[]) => ({
    getSceneElements: vi.fn(() => elements),
    scrollToContent: vi.fn(),
    resetView: vi.fn(),
  });

  it('fits the elements into the view with a margin and never past 100%', () => {
    const api = make([{ id: 'a' }, { id: 'b' }]);
    fitOnOpen(api);

    expect(api.scrollToContent).toHaveBeenCalledWith(api.getSceneElements(), {
      fitToViewport: true,
      viewportZoomFactor: OPEN_VIEWPORT_FACTOR,
      maxZoom: 1,
      animate: false,
    });
    expect(api.resetView).not.toHaveBeenCalled();
  });

  it('opens an empty board at 100%', () => {
    const api = make([]);
    fitOnOpen(api);

    expect(api.resetView).toHaveBeenCalledOnce();
    expect(api.scrollToContent).not.toHaveBeenCalled();
  });
});

describe('coveredWidth', () => {
  const canvas = { right: 1100, width: 1000 };

  it('counts from the left edge of the panel to the right edge of the canvas', () => {
    expect(coveredWidth(canvas, { left: 704, width: 380 })).toBe(396);
  });

  it('is nothing without a panel or with one that is not shown', () => {
    expect(coveredWidth(canvas, null)).toBe(0);
    expect(coveredWidth(canvas, { left: 0, width: 0 })).toBe(0);
  });

  it(`is nothing where less than ${MIN_FREE_WIDTH} px would stay free`, () => {
    expect(coveredWidth(canvas, { left: 100 + MIN_FREE_WIDTH, width: 380 })).toBe(600);
    expect(coveredWidth(canvas, { left: 99 + MIN_FREE_WIDTH, width: 380 })).toBe(0);
  });
});

describe('shiftedScrollX', () => {
  it('moves by half of the change on screen, whatever the zoom, and back again', () => {
    expect(shiftedScrollX({ scrollX: 100, zoom: 1 }, 396)).toBe(-98);
    expect(shiftedScrollX({ scrollX: 100, zoom: 2 }, 396)).toBe(1);
    expect(shiftedScrollX({ scrollX: 1, zoom: 2 }, -396)).toBe(100);
  });
});
