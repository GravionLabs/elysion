import type { Box } from './geometry.js';

/** An upright rectangle. */
export interface Edges {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** The largest upright rectangle around the center of a shape that lies in it and has its proportions. */
export function insideOf({ x, y, width, height, cos, sin, shape }: Box): Edges {
  const share = shape === 'ellipse' ? Math.SQRT1_2 : shape === 'diamond' ? 1 / 2 : 1;
  const across = Math.abs(width * cos) + Math.abs(height * sin);
  const down = Math.abs(width * sin) + Math.abs(height * cos);
  const scale = (share * Math.min(width / (across || 1), height / (down || 1))) / 2;
  return {
    left: x - width * scale,
    right: x + width * scale,
    top: y - height * scale,
    bottom: y + height * scale,
  };
}

/**
 * Places for up to `count` rectangles of one size in `region`, row by row from the top left. Each is `gap` away from the
 * others and from everything in `taken`.
 */
export function freePlaces(
  region: Edges,
  taken: readonly Edges[],
  { width, height }: { width: number; height: number },
  gap: number,
  count: number,
): { x: number; y: number }[] {
  const near = taken.filter(
    (edges) =>
      edges.left < region.right + gap &&
      edges.right > region.left - gap &&
      edges.top < region.bottom + gap &&
      edges.bottom > region.top - gap,
  );
  // A row can only begin at the top or right below something. Whole numbers: many things then share a row to try.
  const belowOf = ({ bottom }: Edges) => Math.ceil(bottom + gap);
  let rows = [...new Set([region.top, ...near.map(belowOf)])]
    .filter((top) => top >= region.top)
    .toSorted((a, b) => a - b);
  const places: { x: number; y: number }[] = [];
  for (let y = rows.shift(); y !== undefined; y = rows.shift()) {
    const top = y;
    if (top + height > region.bottom || places.length >= count) break;
    const inRow = near
      .filter((edges) => edges.top < top + height + gap && edges.bottom + gap > top)
      .toSorted((a, b) => a.left - b.left);
    const before = places.length;
    let x = region.left;
    for (const edges of [...inRow, { left: region.right + gap, right: region.right }]) {
      while (x + width + gap <= edges.left && places.length < count) {
        places.push({ x, y: top });
        x += width + gap;
      }
      x = Math.max(x, edges.right + gap);
    }
    if (places.length > before) {
      const placed = places.slice(before).map((place) => ({
        left: place.x,
        right: place.x + width,
        top,
        bottom: top + height,
      }));
      near.push(...placed);
      rows = [...new Set([...rows, top + height + gap])].toSorted((a, b) => a - b);
    }
  }
  return places;
}
