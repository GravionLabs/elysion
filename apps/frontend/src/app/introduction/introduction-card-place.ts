/** The gap around the card and to the results, as the stylesheet places it. */
const GAP = 16;
/** The width of the card in the stylesheet. */
const WIDTH = 300;
/** Narrower than this the card is not made to fit beside the results. */
const MIN_WIDTH = 200;
/** Where Excalidraw's properties panel ends: 1rem from the left and 12.5rem wide, and a gap. */
const PANEL_END = 16 + 200 + GAP;
/** Kept free at the bottom of the window for the toolbar, in its two rows of the compact layout too. */
const BOTTOM = 174;

/** A box in the window. */
export interface Box {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** Where the card goes instead of its place at the top right: the values of its `top`, `right` and `width`. */
export interface CardPlace {
  readonly top: number;
  readonly right: number;
  readonly width: number;
}

/**
 * Where the card goes so that the open results do not cover it, or `null` for its own place: when they are not in its way, and
 * when the window has no room for both. It never goes to the left edge, where the properties panel is (#1342).
 *
 * `host` is what the card hangs from (as wide as the window, without a height).
 */
export function cardPlace(
  host: Box,
  cardHeight: number,
  results: Box,
  windowHeight: number,
): CardPlace | null {
  const width = Math.min(WIDTH, host.right - host.left - 2 * GAP);
  const right = host.right - GAP;
  const top = host.top + GAP;
  const inTheWay =
    results.left < right &&
    results.right > right - width &&
    results.top < top + cardHeight &&
    results.bottom > top;
  if (!inTheWay) return null;
  const room = results.left - GAP - host.left - PANEL_END;
  if (room >= MIN_WIDTH) {
    return { top: GAP, right: host.right - results.left + GAP, width: Math.min(width, room) };
  }
  const below = results.bottom + GAP;
  return below + cardHeight <= windowHeight - BOTTOM
    ? { top: below - host.top, right: GAP, width }
    : null;
}
