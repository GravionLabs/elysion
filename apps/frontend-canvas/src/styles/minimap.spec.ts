import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const toolbar = readFileSync(join(import.meta.dirname, 'toolbar.css'), 'utf8');
const excalidraw = readFileSync(
  createRequire(import.meta.url).resolve('@excalidraw/excalidraw/index.css'),
  'utf8',
);

/** The declarations of the first rule whose selector is exactly `selector`. */
const rule = (css: string, selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`(?:^|[}\\n])\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
};
const value = (declarations: string, property: string) =>
  declarations.match(new RegExp(`(?:^|[;{\\n])\\s*${property}:\\s*([^;}]+)`))?.[1].trim();

// jsdom lays nothing out, so the widths are compared where they are declared: a new Excalidraw
// that resizes its panel fails here.
describe('the rule lookup', () => {
  it('reads every character of a selector literally', () => {
    expect(rule('.a\\+b { top: 0 }', '.a\\+b').trim()).toBe('top: 0');
    expect(rule('.ab { top: 0 }', '.a*b')).toBe('');
  });
});

describe('the minimap below the property panel', () => {
  const panel = rule(excalidraw, '.excalidraw .App-menu__left');
  const minimap = rule(toolbar, '.elysion-minimap');

  it('is as wide as the panel, border included', () => {
    expect(value(panel, 'box-sizing')).toBe('border-box');
    expect(value(minimap, 'box-sizing')).toBe('border-box');
    expect(value(minimap, 'width')).toBe('var(--elysion-minimap-width)');
    expect(value(rule(toolbar, '.elysion-canvas'), '--elysion-minimap-width')).toBe(
      value(panel, 'width'),
    );
  });

  it('starts where the panel does', () => {
    // The panel sits inside `--editor-container-padding`.
    expect(excalidraw).toContain('--editor-container-padding: 1rem');
    expect(value(minimap, 'left')).toBe('1rem');
  });

  it('is left as much room by the toolbar on both sides', () => {
    const toolbarRule = rule(toolbar, '.elysion-canvas:has(.elysion-minimap) .elysion-toolbar');
    expect(value(toolbarRule, 'max-width')).toBe(
      'calc(100% - 2 * (var(--elysion-minimap-width) + 32px))',
    );
  });
});
