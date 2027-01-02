import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';

/** The stamps in the order of the menu. The name is what a board and the browser store: never rename one. */
export const STAMPS = [
  { name: 'Grin', emoji: '😀' },
  { name: 'Smile', emoji: '🙂' },
  { name: 'Neutral', emoji: '😐' },
  { name: 'Frown', emoji: '🙁' },
  { name: 'Cry', emoji: '😢' },
  { name: 'ThumbsUp', emoji: '👍' },
  { name: 'ThumbsDown', emoji: '👎' },
  { name: 'Heart', emoji: '❤️' },
  { name: 'Star', emoji: '⭐' },
  { name: 'Rocket', emoji: '🚀' },
  { name: 'Fire', emoji: '🔥' },
  { name: 'Idea', emoji: '💡' },
  { name: 'Party', emoji: '🎉' },
  { name: 'Check', emoji: '✅' },
  { name: 'Question', emoji: '❓' },
  { name: 'Warning', emoji: '⚠️' },
] as const;

export type Stamp = (typeof STAMPS)[number];
export type StampName = Stamp['name'];

/** The stamp of a browser that has not used one yet: 👍. */
export const DEFAULT_STAMP: Stamp = STAMPS[5];

/** An emoji is drawn a little larger than its font size: this gives a stamp of about 48 px at 100 % zoom. */
export const STAMP_FONT_SIZE = 40;
/** Helvetica, without an emoji of its own: the system's emoji font draws the stamp. */
export const STAMP_FONT_FAMILY = 2;

/** A stamp with its center at a place of the board: a text element of its own, bound to nothing. */
export function createStamp(stamp: Stamp, center: { x: number; y: number }): ExcalidrawElement {
  const [element] = convertToExcalidrawElements([
    {
      type: 'text',
      text: stamp.emoji,
      // With this alignment the place is the middle of the text.
      x: center.x,
      y: center.y,
      textAlign: 'center',
      verticalAlign: 'middle',
      fontSize: STAMP_FONT_SIZE,
      fontFamily: STAMP_FONT_FAMILY,
      customData: { elysionStamp: stamp.name },
    },
  ]);
  return element;
}

/** Whether an element was made as a stamp, also one that came from a file or another person. */
export function isStamp(element: ExcalidrawElement): boolean {
  const name: unknown = element.customData?.['elysionStamp'];
  return element.type === 'text' && STAMPS.some((stamp) => stamp.name === name);
}
