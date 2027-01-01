import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { describe, expect, it } from 'vitest';
import { SceneStore } from '../scene-store';
import { IDENTITY_COLORS } from '../presence/identity';
import { VotingFrames } from './VotingFrames';

/** The frames over a scene with `a` (100 by 50 at (10,20)) and `b`, turned by half a radian, at a zoom and a scroll. */
function frames(elementIds: readonly string[] | null, zoom = 1, scrollX = 0) {
  const elements = [
    { id: 'a', x: 10, y: 20, width: 100, height: 50, angle: 0 },
    { id: 'b', x: 200, y: 20, width: 100, height: 50, angle: 0.5 },
  ];
  const api = {
    getSceneElements: () => elements,
    getAppState: () => ({ scrollX, scrollY: 0, zoom: { value: zoom } }),
  } as unknown as ExcalidrawImperativeAPI;
  const { container } = render(
    <VotingFrames apiRef={{ current: api }} store={new SceneStore()} elementIds={elementIds} />,
  );
  return [...container.querySelectorAll<HTMLElement>('[data-voting-frame]')];
}

describe('VotingFrames', () => {
  it('frames the elements of the list that are on the board, and no other', () => {
    expect(frames(['b', 'gone']).map((frame) => frame.dataset['votingFrame'])).toEqual(['b']);
    expect(frames(null)).toEqual([]);
  });

  it.each([
    // The element's box on the screen with 8 px around it, at every zoom.
    [1, 0, { left: '2px', top: '12px', width: '116px', height: '66px' }],
    [0.1, 0, { left: '-7px', top: '-6px', width: '26px', height: '21px' }],
    [2, 30, { left: '72px', top: '32px', width: '216px', height: '116px' }],
  ])('lies around the element at zoom %s and scroll %s', (zoom, scrollX, box) => {
    const { left, top, width, height } = frames(['a'], zoom, scrollX)[0].style;

    expect({ left, top, width, height }).toEqual(box);
  });

  it('is turned with the element', () => {
    expect(frames(['b'])[0].style.transform).toBe('rotate(0.5rad)');
  });
});

describe('the look of a frame', () => {
  const css = readFileSync(join(import.meta.dirname, '../styles/voting.css'), 'utf8');
  const tokens = readFileSync(
    createRequire(import.meta.url).resolve('@elysion/design-tokens/tokens.css'),
    'utf8',
  );
  const [light, dark] = tokens.split(":root[data-theme='dark']");
  const color = (theme: string, name: string) =>
    new RegExp(`${name}: (#[0-9a-f]{6});`).exec(theme)![1];
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((offset) => {
      const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  it('is a line of 4 px on the screen in the color for it', () => {
    const rule = /\.elysion-voting-frame \{([^}]*)\}/.exec(css)![1];

    expect(rule).toContain('border: 4px solid var(--c-votable);');
  });

  it.each([
    ['light', light],
    ['dark', dark],
  ])(
    'stands out from the board by 3:1 in the %s theme, in no color of a selection or a person',
    (_name, theme) => {
      const frame = color(theme, '--c-votable');
      const [low, high] = [luminance(frame), luminance(color(theme, '--c-bg'))].sort(
        (a, b) => a - b,
      );

      expect((high + 0.05) / (low + 0.05)).toBeGreaterThanOrEqual(3);
      expect([color(theme, '--c-primary'), ...IDENTITY_COLORS]).not.toContain(frame);
    },
  );
});
