// Excalidraw's own zoom limits and step (its ZOOM_STEP is 0.1, the zoom is clamped to 0.1..30).
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 30;
export const ZOOM_STEP = 0.1;

export interface View {
  scrollX: number;
  scrollY: number;
  /** The zoom factor, 1 is 100%. */
  zoom: number;
  /** The size of the canvas in screen pixels. */
  width: number;
  height: number;
}

/** `value` clamped to Excalidraw's limits and rounded to two decimals, like its own zoom. */
export function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

/**
 * The zoom and scroll that show the same scene point in the middle of the canvas at a new zoom
 * (Excalidraw scrolls by scene units: a scene point `p` is at `(p + scroll) * zoom` on screen).
 */
export function zoomAbout(
  view: View,
  value: number,
): { zoom: number; scrollX: number; scrollY: number } {
  const zoom = clampZoom(value);
  return {
    zoom,
    scrollX: view.scrollX + view.width / 2 / zoom - view.width / 2 / view.zoom,
    scrollY: view.scrollY + view.height / 2 / zoom - view.height / 2 / view.zoom,
  };
}

/** The most a board opens at: a few elements are not blown up, a big board is zoomed out to fit. */
export const OPEN_MAX_ZOOM = 1;
/** The share of the canvas the content covers when a board opens, so there is a margin around it. */
export const OPEN_VIEWPORT_FACTOR = 0.9;

/** What `fitOnOpen` needs of Excalidraw's imperative API. */
export interface FitApi {
  getSceneElements(): readonly unknown[];
  scrollToContent(
    target: readonly unknown[],
    options: {
      fitToViewport: boolean;
      viewportZoomFactor: number;
      maxZoom: number;
      animate: boolean;
    },
  ): void;
  /** The zoom and the scroll of an empty board: 100 %, like Excalidraw's own start. */
  resetView(): void;
}

/**
 * The initial view of a board that was just loaded: all elements in view with a margin at no more than 100 %, and an
 * empty board at 100 %.
 */
export function fitOnOpen(api: FitApi): void {
  const elements = api.getSceneElements();
  if (elements.length === 0) {
    api.resetView();
    return;
  }
  api.scrollToContent(elements, {
    fitToViewport: true,
    viewportZoomFactor: OPEN_VIEWPORT_FACTOR,
    maxZoom: OPEN_MAX_ZOOM,
    animate: false,
  });
}

/** With less of the canvas left free beside a panel, the whole canvas stays the view (narrow windows, phones; #1423). */
export const MIN_FREE_WIDTH = 400;

/**
 * How much of the canvas, from its right edge, a panel makes unusable: everything from the panel's left edge on, from the
 * rectangles of both. 0 without a panel, and where less than `MIN_FREE_WIDTH` would stay free.
 */
export function coveredWidth(
  canvas: { right: number; width: number },
  panel: { left: number; width: number } | null,
): number {
  if (!panel || panel.width <= 0) return 0;
  const covered = canvas.right - panel.left;
  return covered > 0 && canvas.width - covered >= MIN_FREE_WIDTH ? covered : 0;
}

/**
 * The scroll that moves what is on screen with the middle of the free area, when the covered width changes by `delta`
 * screen pixels (negative when a panel closes): half of it, to the left, at the same zoom.
 */
export function shiftedScrollX(view: { scrollX: number; zoom: number }, delta: number): number {
  return view.scrollX - delta / 2 / view.zoom;
}
