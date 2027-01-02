import { describe, expect, it } from 'vitest';
import { boxOf } from './geometry.js';
import { element } from './testing/board.js';
import {
  TYPED,
  breakText,
  cleanText,
  layOutAlone,
  layOutInShape,
  lineWidth,
  styleOf,
} from './text-layout.js';

const shape = (type: string, width: number, height: number) =>
  boxOf(element(type, 'shape', { x: 100, y: 200, width, height }))!;

describe('the width of a line', () => {
  it.each([
    ['Ada', 35.58],
    ['Größe', 56.68],
    ['1 %', 34.46],
    ['', 0],
  ])('%j is %f in size 20', (line, width) => {
    expect(lineWidth(line, 20)).toBeCloseTo(width);
  });

  it('counts a letter with an accent like the letter, also in two code points', () => {
    expect(lineWidth('ä', 20)).toBe(lineWidth('a', 20));
    expect(lineWidth('a\u0308', 20)).toBe(lineWidth('a', 20));
  });

  it('counts an unknown character wide, and an emoji with its parts once', () => {
    expect(lineWidth('Ж', 20)).toBe(20);
    expect(lineWidth('❤️', 20)).toBe(28);
  });
});

describe('a broken text', () => {
  it.each([
    ['at spaces', 'one two three', 75, ['one two', 'three']],
    ['after a hyphen', 'well-known', 60, ['well-', 'known']],
    ['inside a word that is too long', 'aaaaaaa', 40, ['aaa', 'aaa', 'a']],
    ['where it was broken already', 'one\n\ntwo', 200, ['one', '', 'two']],
    ['between characters without spaces, not before a full stop', '日本語。', 60, ['日本', '語。']],
    ['between emojis, never inside of one', '👩‍💻👩‍💻', 60, ['👩‍💻', '👩‍💻']],
  ])('%s', (_case, text, width, lines) => {
    expect(breakText(text, 20, width)).toEqual(lines);
  });

  it('has no spaces at the end of its lines', () => {
    expect(breakText('one   two', 20, 40)).toEqual(['one', 'two']);
  });
});

it('a cleaned text has plain line breaks, no tabs, no control characters and nothing around it', () => {
  expect(cleanText(' \r\na\r\nb\tc\u0007\n ')).toBe('a\nb        c');
});

describe('a text in a shape', () => {
  it('is in the middle in size 20, as if typed', () => {
    const laid = layOutInShape('Ada', shape('rectangle', 200, 100), TYPED)!;
    expect(laid).toMatchObject({
      text: 'Ada',
      originalText: 'Ada',
      fontSize: 20,
      fontFamily: 2,
      lineHeight: 1.25,
      textAlign: 'center',
      verticalAlign: 'middle',
      height: 25,
      y: 237.5,
    });
    expect(laid.width).toBeCloseTo(35.58);
    expect(laid.x).toBeCloseTo(182.21);
  });

  it('keeps how it was aligned', () => {
    const top = { fontSize: 20, textAlign: 'left', verticalAlign: 'top' } as const;
    expect(layOutInShape('Ada', shape('rectangle', 200, 100), top)).toMatchObject({
      x: 105,
      y: 205,
    });
    const bottom = { fontSize: 20, textAlign: 'right', verticalAlign: 'bottom' } as const;
    const laid = layOutInShape('Ada', shape('rectangle', 200, 100), bottom)!;
    expect(laid.x + laid.width).toBeCloseTo(295);
    expect(laid.y + laid.height).toBeCloseTo(295);
  });

  // The space for text is 131 wide in the ellipse and 90 in the diamond.
  it.each([
    ['ellipse', 'one two three', 'one two three'],
    ['diamond', 'one two three', 'one two\nthree'],
  ])('is broken to the space inside a %s and centered', (type, text, broken) => {
    const laid = layOutInShape(text, shape(type, 200, 200), TYPED)!;
    expect(laid.text).toBe(broken);
    expect(laid.originalText).toBe(text);
    expect(laid.x + laid.width / 2).toBeCloseTo(200, 0);
    expect(laid.y + laid.height / 2).toBeCloseTo(300, 0);
  });

  it('gets smaller when it is long, down to 12, and is refused after that', () => {
    const sizeOf = (words: number) =>
      layOutInShape('word '.repeat(words).trim(), shape('rectangle', 200, 100), TYPED)?.fontSize;
    expect([1, 9, 12, 24, 28].map(sizeOf)).toEqual([20, 20, 18, 14, 12]);
    expect(sizeOf(60)).toBeUndefined();
  });

  it('does not fit in a shape without room', () => {
    expect(layOutInShape('a', shape('rectangle', 8, 100), TYPED)).toBeNull();
  });
});

describe('a text that lies in no shape', () => {
  const old = (more: object) =>
    element('text', 'goal', { x: 100, y: 50, width: 100, height: 25, fontSize: 20, ...more });
  const frame = boxOf(element('frame', 'frame', { width: 300, height: 100 }));

  it('grows from where it is aligned to', () => {
    expect(layOutAlone('Ada', old({ textAlign: 'left' }), undefined)).toMatchObject({
      x: 100,
      y: 50,
    });
    const centered = layOutAlone('Ada', old({ textAlign: 'center' }), undefined)!;
    expect(centered.x + centered.width / 2).toBeCloseTo(150);
  });

  it('keeps a width that somebody set', () => {
    const laid = layOutAlone('one two three', old({ autoResize: false }), undefined);
    expect(laid).toMatchObject({ text: 'one two\nthree', width: 100, height: 50 });
  });

  it('gets smaller to stay in its frame, and is refused when it cannot', () => {
    const inFrame = (text: string) => layOutAlone(text, old({ textAlign: 'left' }), frame);
    expect(inFrame('a'.repeat(20))?.fontSize).toBe(16);
    expect(inFrame('a'.repeat(40))).toBeNull();
  });
});

it('a style with missing or wrong values is the one of a typed text', () => {
  const text = element('text', 'text', { fontSize: -1, textAlign: 'start', verticalAlign: null });
  expect(styleOf(text)).toEqual(TYPED);
});
