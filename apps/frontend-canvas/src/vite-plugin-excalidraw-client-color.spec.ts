import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { replaceClientColor } from '../vite-plugin-excalidraw-client-color';
import { IDENTITY_COLORS } from './presence/identity';

// The entry files of the installed library: what the build really changes.
const dist = join(process.cwd(), 'node_modules/@excalidraw/excalidraw/dist');
const entry = (build: 'dev' | 'prod') => readFileSync(join(dist, build, 'index.js'), 'utf8');

type LabelColors = (context: unknown, color: string) => { fill: string; text: string } | null;

/** The function the plugin adds to the library's code. */
function labelColors(code: string): LabelColors {
  const source = code.slice(code.lastIndexOf('function elysionLabelColors'));
  // oxlint-disable-next-line typescript/no-implied-eval -- runs the code the plugin writes, which is the thing under test
  return new Function(`${source}; return elysionLabelColors;`)() as LabelColors;
}

/** A color as the screen shows it: in the dark theme after `invert(93%) hue-rotate(180deg)`. */
function seen(hex: string, dark: boolean): number {
  let [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  if (dark) {
    [r, g, b] = [r, g, b].map((c) => 0.93 - 0.86 * c);
    [r, g, b] = [
      -0.574 * r + 1.43 * g + 0.144 * b,
      0.426 * r + 0.43 * g + 0.144 * b,
      0.426 * r + 1.43 * g - 0.856 * b,
    ];
  }
  const [x, y, z] = [r, g, b]
    .map((c) => Math.min(1, Math.max(0, c)))
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
}

describe('replaceClientColor', () => {
  it('returns the color of the collaborator first, in the development build and in the minified one', () => {
    const dev = replaceClientColor(entry('dev'));
    const prod = replaceClientColor(entry('prod'));

    expect(dev).toContain(
      'var getClientColor = (socketId, collaborator) => { if (collaborator?.color?.background) return collaborator.color.background;',
    );
    expect(prod).toMatch(/\([\w$]+,([\w$]+)\)=>\1\?\.color\?\.background\|\|`hsl\(/);
    // Without a color the computation of the library stays.
    expect(dev).toContain('const hue = hash % 37 * 10;');
    expect(prod).toContain('%37*10}, 100%, 83%)`');
    for (const code of [dev, prod]) {
      expect(code?.match(/elysionLabelColors\([\w$]+,[\w$]+\)\?\.(fill|text)/g)).toHaveLength(2);
    }
  });

  it('reports a library without the function', () => {
    expect(replaceClientColor('nothing here')).toBeNull();
    const renamed = entry('dev').replace('var getClientColor =', 'var colorOf =');
    expect(replaceClientColor(renamed)).toBeNull();
  });

  it.each([false, true])('keeps the name readable on every color (dark theme: %s)', (dark) => {
    const pick = labelColors(replaceClientColor(entry('prod'))!);
    const context = { canvas: { closest: () => (dark ? {} : null) } };

    for (const color of IDENTITY_COLORS) {
      const { fill, text } = pick(context, color)!;
      const [low, high] = [seen(fill, dark), seen(text, dark)].sort((a, b) => a - b);
      expect((high + 0.05) / (low + 0.05), color).toBeGreaterThanOrEqual(4.5);
      // Only green in the dark theme needs another shade than the avatar's color.
      if (!dark || color !== '#22c55e') expect(fill).toBe(color);
    }
    expect(pick(context, 'hsl(10, 100%, 83%)')).toBeNull();
  });
});
