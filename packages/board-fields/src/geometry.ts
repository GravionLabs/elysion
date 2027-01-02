import type { RawElement } from './scene.js';

/** Where an element lies. `left` to `bottom` are the box around it after it was turned. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly cos: number;
  readonly sin: number;
  readonly shape: unknown;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

const finite = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** The place of an element; `x` and `y` are its center. `undefined` when it has no usable position. */
export function boxOf(element: RawElement): Box | undefined {
  const startX = finite(element['x']);
  const startY = finite(element['y']);
  if (startX === undefined || startY === undefined) return undefined;
  const spanX = finite(element['width']) ?? 0;
  const spanY = finite(element['height']) ?? 0;
  const angle = finite(element['angle']) ?? 0;
  const x = startX + spanX / 2;
  const y = startY + spanY / 2;
  const width = Math.abs(spanX);
  const height = Math.abs(spanY);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const halfWidth = (Math.abs(width * cos) + Math.abs(height * sin)) / 2;
  const halfHeight = (Math.abs(width * sin) + Math.abs(height * cos)) / 2;
  return {
    x,
    y,
    width,
    height,
    cos,
    sin,
    shape: element['type'],
    left: x - halfWidth,
    right: x + halfWidth,
    top: y - halfHeight,
    bottom: y + halfHeight,
  };
}

function contains(box: Box, x: number, y: number): boolean {
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) return false;
  const dx = x - box.x;
  const dy = y - box.y;
  // Turned back, so that the sides of the box are upright; 1 is the edge.
  const across = Math.abs(dx * box.cos + dy * box.sin) / (box.width / 2 || 1);
  const down = Math.abs(dy * box.cos - dx * box.sin) / (box.height / 2 || 1);
  if (box.shape === 'ellipse') return across ** 2 + down ** 2 <= 1;
  if (box.shape === 'diamond') return across + down <= 1;
  return across <= 1 && down <= 1;
}

interface Placed {
  readonly box: Box | undefined;
}

/** Finds the smallest of `items` that a center lies in; of two with the same size the one drawn on top. */
export function smallestAround<T extends Placed>(
  items: readonly T[],
): (box: Box | undefined) => T | undefined {
  const bySize = items
    .toReversed()
    .flatMap((item) => (item.box ? [{ item, box: item.box }] : []))
    .toSorted((a, b) => a.box.width * a.box.height - b.box.width * b.box.height);
  return (box) => box && bySize.find((candidate) => contains(candidate.box, box.x, box.y))?.item;
}

/**
 * From top to bottom, and from left to right in a row. Things are in one row when their tops differ by at most half the
 * height of the lower one: nobody places notes to the pixel. What has no place comes last.
 */
export function inReadingOrder<T extends Placed>(items: readonly T[]): T[] {
  const placed = items
    .flatMap((item) => (item.box ? [{ item, box: item.box }] : []))
    .toSorted((a, b) => a.box.top - b.box.top);
  const rows: (typeof placed)[] = [];
  for (const entry of placed) {
    const first = rows.at(-1)?.[0].box;
    const height = first && Math.min(first.bottom - first.top, entry.box.bottom - entry.box.top);
    if (first && height !== undefined && entry.box.top - first.top <= height / 2) {
      rows.at(-1)?.push(entry);
    } else {
      rows.push([entry]);
    }
  }
  return [
    ...rows.flatMap((row) => row.toSorted((a, b) => a.box.left - b.box.left)),
    ...items.filter((item) => !item.box).map((item) => ({ item })),
  ].map(({ item }) => item);
}
