import { type Box, boxOf } from './geometry.js';
import type { RawElement } from './scene.js';

/**
 * Breaks and places texts as Excalidraw does it (0.18, `wrapText` and `computeBoundTextPosition`), without a canvas to
 * measure them: a text written here stays as it is when somebody edits it or moves its shape.
 */

/** Helvetica, `fontFamily` of Excalidraw: the font of the app, and the one the widths below are for. */
export const FONT_FAMILY = 2;
export const LINE_HEIGHT = 1.25;
/** The size of a text typed in the app. */
export const FONT_SIZE = 20;
const SMALLER_SIZES = [18, 16, 14, 12];
/** The space between the edge of a shape and its text. */
const PADDING = 5;

/** Widths in Helvetica (the same in Arial and Liberation Sans), in thousandths of the font size. */
const WIDTHS: ReadonlyMap<string, number> = new Map(
  (
    [
      [191, "'"],
      [222, 'ijl‘’‚ł'],
      [260, '|¦'],
      [278, ' \u00A0!,./:;I[\\]ftıìíîï'],
      [333, '()-`r¡¨²³´·¸¹“”„‹›ľ'],
      [355, '"{}•'],
      [370, 'ºª'],
      [400, '*°ť'],
      [469, '^'],
      [500, 'Jcksvxyz'],
      [556, '#$0123456789?L_abdeghnopqu¢£¤¥§«»ðþđ–†‡€¶¯±÷Ł'],
      [584, '+<=>~¬×−µ'],
      [611, 'FTZ¿ßøď'],
      [667, '&ABEKPSVXYÞ'],
      [722, 'CDHNRUwÐĐ'],
      [737, '©®'],
      [778, 'GOQØ'],
      [833, 'Mm'],
      [889, '%æ¼½¾'],
      [944, 'Wœ'],
      [1000, 'ÆŒ—…‰™←→'],
      [1015, '@'],
    ] as const
  ).flatMap(([width, characters]) =>
    Array.from(characters, (character) => [character, width] as const),
  ),
);
/** An unknown character counts as wide, so that a line is rather too short than too long. */
const UNKNOWN_WIDTH = 1000;
const EMOJI_WIDTH = 1400;

function characterWidth(character: string): number {
  const width = WIDTHS.get(character) ?? WIDTHS.get(character.normalize('NFD').charAt(0));
  if (width !== undefined) return width;
  // Accents, joiners and variation selectors are drawn on or with the character before them.
  if (/^[\p{M}\u200B-\u200D]$/u.test(character)) return 0;
  return /^\p{Extended_Pictographic}$/u.test(character) ? EMOJI_WIDTH : UNKNOWN_WIDTH;
}

/** The width of one line, in pixels. */
export function lineWidth(line: string, fontSize: number): number {
  let width = 0;
  for (const character of line) width += characterWidth(character);
  return (width * fontSize) / 1000;
}

/** A text as Excalidraw stores it: `\n` between lines, spaces for a tab, no other control characters, none around it. */
export function cleanText(text: string): string {
  return text
    .toWellFormed()
    .normalize('NFC')
    .replaceAll(/\r\n?/g, '\n')
    .replaceAll('\t', ' '.repeat(8))
    .replaceAll(/[^\P{Cc}\n]/gu, '')
    .trim();
}

const CJK = String.raw`\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}`;
/** Where a line can end: at a space, after a hyphen, around an emoji and between Chinese, Japanese and Korean characters. */
const BREAKS = new RegExp(
  [
    String.raw`(?=\s)`,
    String.raw`(?<=[\s-])`,
    String.raw`(?<!\u200D)(?=\p{Extended_Pictographic})`,
    String.raw`(?<![([{（［｛〈《「『【〔])(?=[${CJK}])`,
    String.raw`(?<=[${CJK}])(?![-\p{M}>)\]}.,:;!?…/）］｝〉》」』】〕。．，、？！：；・])`,
  ].join('|'),
  'u',
);
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** A word that is wider than the line, in pieces. */
function brokenWord(word: string, fontSize: number, maxWidth: number): string[] {
  const pieces = [''];
  for (const { segment } of graphemes.segment(word)) {
    const longer = `${pieces.at(-1)}${segment}`;
    if (longer === segment || lineWidth(longer, fontSize) <= maxWidth) {
      pieces[pieces.length - 1] = longer;
    } else pieces.push(segment);
  }
  return pieces;
}

function brokenLine(line: string, fontSize: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const token of line.split(BREAKS)) {
    // A space at the end of a line may stand over the edge.
    if (/^\s$/.test(token) || lineWidth(current + token, fontSize) <= maxWidth) {
      current += token;
      continue;
    }
    if (current !== '') lines.push(current.trimEnd());
    const pieces = brokenWord(token, fontSize, maxWidth);
    lines.push(...pieces.slice(0, -1));
    current = pieces.at(-1) ?? '';
  }
  return [...lines, current.trimEnd()];
}

/** The lines of a text, none wider than `maxWidth` unless a single character is. */
export function breakText(text: string, fontSize: number, maxWidth: number): string[] {
  return text
    .split('\n')
    .flatMap((line) =>
      lineWidth(line, fontSize) <= maxWidth ? [line] : brokenLine(line, fontSize, maxWidth),
    );
}

/** The look of a text: how large it is at most, and how it is aligned. */
export interface TextStyle {
  fontSize: number;
  textAlign: 'left' | 'center' | 'right';
  verticalAlign: 'top' | 'middle' | 'bottom';
}

/** How the app aligns a text that somebody types into a shape. */
export const TYPED: TextStyle = {
  fontSize: FONT_SIZE,
  textAlign: 'center',
  verticalAlign: 'middle',
};

/** The look a text has already; what is missing or unknown is as if typed. */
export function styleOf(text: RawElement): TextStyle {
  const { fontSize, textAlign, verticalAlign } = text;
  return {
    fontSize:
      typeof fontSize === 'number' && Number.isFinite(fontSize) && fontSize > 0
        ? fontSize
        : TYPED.fontSize,
    textAlign: textAlign === 'left' || textAlign === 'right' ? textAlign : TYPED.textAlign,
    verticalAlign:
      verticalAlign === 'top' || verticalAlign === 'bottom' ? verticalAlign : TYPED.verticalAlign,
  };
}

/** The values of a text element that say what it shows and where. */
export interface LaidText extends TextStyle {
  text: string;
  originalText: string;
  fontFamily: number;
  lineHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Rectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where Excalidraw puts the text of a shape. */
function textAreaOf(box: Box): Rectangle {
  const left = box.x - box.width / 2;
  const top = box.y - box.height / 2;
  const inner = (share: number, offset: number): Rectangle => ({
    x: left + box.width * offset + PADDING,
    y: top + box.height * offset + PADDING,
    width: Math.round(box.width * share) - PADDING * 2,
    height: Math.round(box.height * share) - PADDING * 2,
  });
  if (box.shape === 'ellipse') return inner(Math.SQRT2 / 2, (1 - Math.SQRT2 / 2) / 2);
  if (box.shape === 'diamond') return inner(1 / 2, 1 / 4);
  return {
    x: left + PADDING,
    y: top + PADDING,
    width: box.width - PADDING * 2,
    height: box.height - PADDING * 2,
  };
}

/** The share of the free space that is before the text. */
const BEFORE = { left: 0, top: 0, center: 0.5, middle: 0.5, right: 1, bottom: 1 } as const;

/** The first result of `layOut`, from the size of the style down to 12. */
function largest<T>(fontSize: number, layOut: (size: number) => T | null): T | null {
  for (const size of [fontSize, ...SMALLER_SIZES.filter((smaller) => smaller < fontSize)]) {
    const laid = layOut(size);
    if (laid !== null) return laid;
  }
  return null;
}

function measured(text: string, style: TextStyle, fontSize: number, maxWidth: number) {
  const lines = breakText(text, fontSize, maxWidth);
  return {
    ...style,
    fontSize,
    fontFamily: FONT_FAMILY,
    lineHeight: LINE_HEIGHT,
    text: lines.join('\n'),
    originalText: text,
    width: Math.max(...lines.map((line) => lineWidth(line, fontSize))),
    height: lines.length * fontSize * LINE_HEIGHT,
  };
}

/** A text inside a shape, in the largest size that fits; `null` when it does not fit in the smallest one either. */
export function layOutInShape(text: string, shape: Box, style: TextStyle): LaidText | null {
  const area = textAreaOf(shape);
  return largest(style.fontSize, (fontSize) => {
    const laid = measured(text, style, fontSize, area.width);
    if (laid.width > area.width || laid.height > area.height) return null;
    return {
      ...laid,
      x: area.x + (area.width - laid.width) * BEFORE[style.textAlign],
      y: area.y + (area.height - laid.height) * BEFORE[style.verticalAlign],
    };
  });
}

/**
 * A new text for a text element that lies in no shape. It starts where the old one does and grows from there, or keeps its
 * width when somebody set it (`autoResize` is off). Inside `frame` it has to stay there, and is `null` when it cannot.
 */
export function layOutAlone(
  text: string,
  element: RawElement,
  frame: Box | undefined,
): LaidText | null {
  const old = boxOf(element);
  if (!old) return null;
  const style = styleOf(element);
  const fixed = element['autoResize'] === false;
  return largest(style.fontSize, (fontSize) => {
    const laid = measured(text, style, fontSize, fixed ? old.width : Number.POSITIVE_INFINITY);
    const width = fixed ? old.width : laid.width;
    const x = old.x - old.width / 2 + (old.width - width) * BEFORE[style.textAlign];
    const placed = { ...laid, width, x, y: old.y - old.height / 2 };
    const box = boxOf({ ...placed, id: element.id, angle: element['angle'] });
    const fits =
      !frame ||
      (box !== undefined &&
        box.left >= frame.left &&
        box.right <= frame.right &&
        box.top >= frame.top &&
        box.bottom <= frame.bottom);
    return fits && laid.width <= width ? placed : null;
  });
}
