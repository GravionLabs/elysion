import { describe, expect, it, vi } from 'vitest';
import {
  drawEmoji,
  placeLine,
  replaceEmoji,
  splitEmoji,
  withoutEmoji,
  type Piece,
} from './pdf-emoji';

const emojiOf = (text: string) =>
  splitEmoji(text)
    .filter((piece) => piece.emoji)
    .map((piece) => piece.text);

describe('splitEmoji', () => {
  it('splits a text into words and emoji', () => {
    expect(splitEmoji('Hi 😀 there')).toEqual([
      { text: 'Hi ', emoji: false },
      { text: '😀', emoji: true },
      { text: ' there', emoji: false },
    ]);
  });

  it.each(['👍🏽', '👩‍💻', '🇩🇪', '❤️', '⚠️', '1️⃣', '❤', '✅', '❓', '⭐'])(
    'keeps %s as one emoji',
    (emoji) => {
      expect(emojiOf(`a${emoji}b`)).toEqual([emoji]);
    },
  );

  it('splits neighbours into one each', () => {
    expect(emojiOf('🙂🙁🇩🇪🇫🇷')).toEqual(['🙂', '🙁', '🇩🇪', '🇫🇷']);
  });

  it('leaves letters, digits and the symbols of Helvetica as text', () => {
    const text = 'Ärger 1 # * © ® ™ € – “x”';
    expect(splitEmoji(text)).toEqual([{ text, emoji: false }]);
  });

  it('removes the emoji for text that shows none', () => {
    expect(withoutEmoji('a 👩‍💻 b')).toBe('a  b');
  });
});

describe('placeLine', () => {
  const width = (piece: Piece) => (piece.emoji ? 20 : piece.text.length * 10);

  it.each([
    ['start', 100],
    ['middle', 70],
    ['end', 40],
  ] as const)('places the pieces of a line anchored at the %s', (anchor, first) => {
    const placed = placeLine('ab😀cd', 100, anchor, width);

    expect(placed.map((piece) => piece.x)).toEqual([first, first + 20, first + 40]);
  });
});

describe('replaceEmoji', () => {
  const picture = {
    href: 'data:image/png;base64,AA==',
    advance: 1.25,
    left: 0.1,
    ascent: 1,
    width: 1.4,
    height: 1.2,
  };
  const svgOf = (inner: string) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.innerHTML = inner;
    return svg;
  };
  const textWidth = (text: string) => text.length * 5;

  it('puts an image at the place and in the size of the emoji, inside the rotated group', () => {
    const svg = svgOf(
      '<g transform="rotate(45)"><text x="50" y="30" font-size="20px" text-anchor="middle" fill="#ff0000">ab 😀 cd</text></g>',
    );
    const draw = vi.fn(() => picture);

    replaceEmoji(svg, textWidth, draw);

    const group = svg.querySelector('g')!;
    expect([...group.children].map((child) => child.tagName)).toEqual(['text', 'image', 'text']);
    // 15 + 25 + 15 wide, around 50.
    expect(group.children[0].getAttribute('x')).toBe('22.5');
    expect(group.children[0].getAttribute('text-anchor')).toBe('start');
    const image = group.children[1];
    expect(Number(image.getAttribute('x'))).toBeCloseTo(35.5);
    expect(Number(image.getAttribute('y'))).toBe(10);
    expect(Number(image.getAttribute('width'))).toBe(28);
    expect(Number(image.getAttribute('height'))).toBe(24);
    expect(group.children[2].getAttribute('x')).toBe('62.5');
    expect(draw).toHaveBeenCalledWith('😀', '#ff0000');
  });

  it('does every line of a text with several lines', () => {
    const svg = svgOf('<g><text y="20">one 🚀</text><text y="44">🔥</text></g>');

    replaceEmoji(svg, textWidth, () => picture);

    expect(svg.querySelectorAll('image')).toHaveLength(2);
    expect(svg.querySelectorAll('text')).toHaveLength(1);
  });

  it('leaves a text without emoji as it is', () => {
    const svg = svgOf('<g><text x="3" text-anchor="end">plain  text</text></g>');
    const before = svg.innerHTML;

    replaceEmoji(svg, textWidth, () => picture);

    expect(svg.innerHTML).toBe(before);
  });

  it('leaves an emoji out that cannot be drawn', () => {
    const svg = svgOf('<text>a😀</text>');

    replaceEmoji(svg, textWidth, () => null);

    expect(svg.textContent).toBe('a');
    expect(svg.querySelector('image')).toBeNull();
  });
});

describe('drawEmoji', () => {
  it('draws the emoji on a canvas that fits it and returns lengths as parts of the font size', () => {
    const fillText = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: () => ({
        width: 320,
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: 316,
        actualBoundingBoxAscent: 240,
        actualBoundingBoxDescent: 60,
      }),
      fillText,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AA==',
    );

    expect(drawEmoji('😀', '#000000')).toEqual({
      href: 'data:image/png;base64,AA==',
      advance: 1.25,
      left: 2 / 256,
      ascent: 242 / 256,
      width: 320 / 256,
      height: 304 / 256,
    });
    expect(fillText).toHaveBeenCalledWith('😀', 2, 242);
    vi.restoreAllMocks();
  });
});
