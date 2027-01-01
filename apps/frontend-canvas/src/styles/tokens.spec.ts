import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const tokens = readFileSync(
  createRequire(import.meta.url).resolve('@elysion/design-tokens/tokens.css'),
  'utf8',
);
const defined = new Set([...tokens.matchAll(/^\s*(--[\w-]+):/gm)].map((match) => match[1]));
const folder = import.meta.dirname;

// A `var()` with an unknown color falls back to a fixed one, which is wrong in one of the two themes and fails nowhere else.
describe.each(readdirSync(folder).filter((name) => name.endsWith('.css')))('%s', (name) => {
  it('uses only colors of the design tokens', () => {
    const css = readFileSync(join(folder, name), 'utf8');
    const used = [...css.matchAll(/var\((--c(?:olor)?-[\w-]+)/g)].map((match) => match[1]);
    expect(used.filter((token) => !defined.has(token))).toEqual([]);
  });
});
