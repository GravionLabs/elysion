// The PDF's built-in Helvetica has no emoji (😀 comes out as `Ø=Þ`), so every emoji of the board's SVG is replaced by a
// picture of it, drawn by the browser, before the SVG is converted (#1371).

/** A run of text, or one emoji: what people see as one character (👩‍💻, 🇩🇪, 👍🏽, ⚠️). */
export interface Piece {
  text: string;
  emoji: boolean;
}

export interface PlacedPiece extends Piece {
  /** Where the piece starts. */
  x: number;
  width: number;
}

export type TextAnchor = 'start' | 'middle' | 'end';

/** Shown as a picture by default, asked to be (U+FE0F), a keycap or a flag. */
const PICTURE = /\p{Emoji_Presentation}|\p{Emoji}\uFE0F|\u20E3|\p{Regional_Indicator}/u;
const SYMBOL = /\p{Extended_Pictographic}/u;
/** Symbols that Helvetica has: they stay text unless they ask to be a picture. */
const IN_HELVETICA = new Set(['©', '®', '™']);

function isEmoji(character: string): boolean {
  return PICTURE.test(character) || (SYMBOL.test(character) && !IN_HELVETICA.has(character));
}

export function splitEmoji(text: string): Piece[] {
  const pieces: Piece[] = [];
  for (const { segment } of new Intl.Segmenter().segment(text)) {
    const emoji = isEmoji(segment);
    const last = pieces.at(-1);
    if (!emoji && last && !last.emoji) last.text += segment;
    else pieces.push({ text: segment, emoji });
  }
  return pieces;
}

export function hasEmoji(text: string): boolean {
  return splitEmoji(text).some((piece) => piece.emoji);
}

/** For text that is written where no picture is drawn: rather nothing than wrong characters. */
export function withoutEmoji(text: string): string {
  return splitEmoji(text)
    .filter((piece) => !piece.emoji)
    .map((piece) => piece.text)
    .join('');
}

/** The pieces of one line, each with the place where it starts, when the line is anchored at `x`. */
export function placeLine(
  text: string,
  x: number,
  anchor: TextAnchor,
  widthOf: (piece: Piece) => number,
): PlacedPiece[] {
  const measured = splitEmoji(text).map((piece) => ({ ...piece, width: widthOf(piece) }));
  const total = measured.reduce((sum, piece) => sum + piece.width, 0);
  let next = anchor === 'middle' ? x - total / 2 : anchor === 'end' ? x - total : x;
  return measured.map((piece) => {
    const placed = { ...piece, x: next };
    next += piece.width;
    return placed;
  });
}

/** An emoji as a picture. The lengths are parts of the font size, from the point where the emoji stands on the baseline. */
export interface EmojiPicture {
  /** The PNG as a data URL. */
  href: string;
  /** How far the next character is. */
  advance: number;
  /** How far the picture reaches to the left of the point and above it, and its size. */
  left: number;
  ascent: number;
  width: number;
  height: number;
}

/** `null` when the emoji cannot be drawn: it is then left out. */
export type DrawEmoji = (emoji: string, color: string) => EmojiPicture | null;

/** The pixels per font size of a picture: one size for all, so that an emoji used often is the same data and stored once. */
const EM = 256;
const EMOJI_FONT = `${EM}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;

/** Draws an emoji with the browser's canvas, as the board does. */
export const drawEmoji: DrawEmoji = (emoji, color) => {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.font = EMOJI_FONT;
  const metrics = context.measureText(emoji);
  // A few pixels of room: the edge of a glyph is smoothed beyond its box.
  const left = Math.ceil(metrics.actualBoundingBoxLeft) + 2;
  const ascent = Math.ceil(metrics.actualBoundingBoxAscent) + 2;
  const width = left + Math.ceil(metrics.actualBoundingBoxRight) + 2;
  const height = ascent + Math.ceil(metrics.actualBoundingBoxDescent) + 2;
  if (!(width > 0 && height > 0)) return null;
  canvas.width = width;
  canvas.height = height;
  // A new size resets the context.
  context.font = EMOJI_FONT;
  context.fillStyle = color;
  context.fillText(emoji, left, ascent);
  return {
    href: canvas.toDataURL('image/png'),
    advance: metrics.width / EM,
    left: left / EM,
    ascent: ascent / EM,
    width: width / EM,
    height: height / EM,
  };
};

/**
 * Replaces the emoji in the SVG's texts by pictures. A line with emoji becomes a `text` per run of words and an `image` per
 * emoji, each at its place, inside the same parent (so rotation, clipping and opacity hold). Other texts are not touched.
 * `textWidth` measures in the font the words are written in.
 */
export function replaceEmoji(
  svg: SVGSVGElement,
  textWidth: (text: string, fontSize: number) => number,
  draw: DrawEmoji,
): void {
  for (const line of svg.querySelectorAll('text')) {
    const content = line.textContent ?? '';
    // Excalidraw writes one `text` per line, without children.
    if (line.childElementCount > 0 || !hasEmoji(content)) continue;
    const size = Number.parseFloat(line.getAttribute('font-size') ?? '') || 16;
    const y = Number(line.getAttribute('y') ?? 0);
    const color = line.getAttribute('fill') ?? '#000000';
    const pictures = new Map<string, EmojiPicture | null>();
    const pictureOf = (emoji: string) => {
      if (!pictures.has(emoji)) pictures.set(emoji, draw(emoji, color));
      return pictures.get(emoji) ?? null;
    };
    const placed = placeLine(
      content,
      Number(line.getAttribute('x') ?? 0),
      (line.getAttribute('text-anchor') ?? 'start') as TextAnchor,
      (piece) =>
        piece.emoji ? (pictureOf(piece.text)?.advance ?? 0) * size : textWidth(piece.text, size),
    );
    const nodes: Element[] = [];
    for (const piece of placed) {
      if (!piece.emoji) {
        if (piece.text.trim() === '') continue;
        const words = line.cloneNode() as SVGTextElement;
        words.textContent = piece.text;
        words.setAttribute('x', String(piece.x));
        words.setAttribute('text-anchor', 'start');
        nodes.push(words);
        continue;
      }
      const picture = pictureOf(piece.text);
      if (!picture) continue;
      const image = line.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'image');
      image.setAttribute('href', picture.href);
      image.setAttribute('x', String(piece.x - picture.left * size));
      image.setAttribute('y', String(y - picture.ascent * size));
      image.setAttribute('width', String(picture.width * size));
      image.setAttribute('height', String(picture.height * size));
      image.setAttribute('preserveAspectRatio', 'none');
      nodes.push(image);
    }
    line.replaceWith(...nodes);
  }
}
