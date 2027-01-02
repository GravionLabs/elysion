import { convertToExcalidrawElements, exportToSvg } from '@excalidraw/excalidraw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawElementImage, frameClipPath, startElement } from './emoji-colors';

const scene = (...texts: string[]) =>
  convertToExcalidrawElements(texts.map((text, i) => ({ type: 'text', text, x: 0, y: i * 50 })));

const svgOf = (texts: string[], exportWithDarkMode: boolean) =>
  exportToSvg({
    elements: scene(...texts),
    appState: { exportWithDarkMode, exportBackground: true, viewBackgroundColor: '#ffffff' },
    files: null,
    skipInliningFonts: true,
  });

/** What is drawn, in order: the text (or the element's name) and whether the dark filter is on it. */
const drawn = (svg: SVGSVGElement) =>
  [...svg.querySelectorAll('text, rect')].map((node) => [
    node.textContent || node.localName,
    node.closest('[filter]') !== null,
  ]);

describe('a dark SVG export', () => {
  it('has the filter on everything but the emoji, in the order of the board', async () => {
    const svg = await svgOf(['below', '👍', 'well 👍 done'], true);

    expect(drawn(svg)).toEqual([
      ['rect', true],
      ['below', true],
      ['👍', false],
      ['well 👍 done', true],
    ]);
  });

  it('stays as the library makes it without emoji, and so does a light one', async () => {
    const dark = await svgOf(['words'], true);
    expect(dark.getAttribute('filter')).toBe('invert(93%) hue-rotate(180deg)');
    expect(dark.querySelector('filter')).toBeNull();

    const light = await svgOf(['👍', 'words'], false);
    expect(light.querySelector('[filter], filter')).toBeNull();
  });
});

describe('the canvas below the board', () => {
  afterEach(() => document.body.replaceChildren());

  /** The library's canvas as it stands in the page. */
  function board(theme: 'light' | 'dark') {
    const root = document.createElement('div');
    root.className = `excalidraw theme--${theme}`;
    const canvas = document.createElement('canvas');
    canvas.className = 'excalidraw__canvas static';
    root.append(canvas);
    document.body.append(root);
    const context = canvas.getContext('2d')!;
    const draw = (text: string) =>
      drawElementImage(
        context,
        { type: 'text', text },
        { theme },
        document.createElement('canvas'),
        0,
        0,
        10,
        10,
      );
    return { root, canvas, context, draw };
  }
  const layerOf = (root: Element) => root.querySelector<HTMLCanvasElement>('.elysion-emoji-layer');

  it('is there for an emoji in the dark theme only, without the filter', () => {
    const light = board('light');
    light.draw('👍');
    expect(layerOf(light.root)).toBeNull();

    const dark = board('dark');
    dark.draw('words');
    expect(layerOf(dark.root)).toBeNull();
    dark.draw('👍');
    expect(layerOf(dark.root)?.nextSibling).toBe(dark.canvas);
    expect(layerOf(dark.root)?.style.filter).toBe('none');
  });

  it('clips an emoji only when the library clips it, not for another element of its frame', () => {
    const { root, context, draw } = board('dark');
    startElement(context);
    frameClipPath(context, { width: 50, height: 50 }, 8);
    const clip = vi.spyOn(layerOf(root)!.getContext('2d')!, 'clip');
    draw('👍');
    expect(clip).toHaveBeenCalledTimes(1);

    // Dragged out of the frame: the library draws it without a clip, though it still belongs to the frame.
    startElement(context);
    draw('👍');
    expect(clip).toHaveBeenCalledTimes(1);
  });
});
