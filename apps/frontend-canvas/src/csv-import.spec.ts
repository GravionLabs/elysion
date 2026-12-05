import { describe, expect, it } from 'vitest';
import {
  MAX_CSV_NOTES,
  detectShape,
  gridCenters,
  layoutNotes,
  nearestStickyColor,
  parseCsv,
  parseStickyCsv,
} from './csv-import';
import type { CsvImportError } from './csv-import';
import { STICKY_SIZE } from './sticky-note';

import miroCsv from './fixtures/miro-sticky-notes.csv?raw';
import muralCsv from './fixtures/mural-sticky-notes.csv?raw';
import plainCsv from './fixtures/plain-notes.csv?raw';
import unknownCsv from './fixtures/unknown.csv?raw';

const fixtures: Record<string, string> = {
  'miro-sticky-notes.csv': miroCsv,
  'mural-sticky-notes.csv': muralCsv,
  'plain-notes.csv': plainCsv,
  'unknown.csv': unknownCsv,
};
const fixture = (name: string) => fixtures[name] ?? '';
const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as CsvImportError).code;
  }
  return null;
};

describe('parseCsv', () => {
  it('keeps a comma inside a line of a one-column file', () => {
    expect(parseCsv('Idea\nBuy milk, eggs')).toEqual([['Idea'], ['Buy milk, eggs']]);
  });

  it('handles quotes, doubled quotes, line breaks in a field, CRLF and a BOM', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n"l1\nl2",z')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['l1\nl2', 'z'],
    ]);
  });
  it('takes a semicolon from the header and drops blank lines', () => {
    expect(parseCsv('a;b\n\n1;2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('parseStickyCsv', () => {
  it('reads the Miro shape', () => {
    const { shape, notes } = parseStickyCsv(fixture('miro-sticky-notes.csv'));
    expect(shape).toBe('miro');
    expect(notes.map((n) => n.text)).toEqual([
      'First idea',
      'Second, with comma',
      'Line one\nline two',
    ]);
    expect(notes.map((n) => n.color.name)).toEqual(['Yellow', 'Red', 'Blue']);
  });
  it('reads the Mural shape', () => {
    const { shape, notes } = parseStickyCsv(fixture('mural-sticky-notes.csv'));
    expect(shape).toBe('mural');
    expect(notes.map((n) => n.text)).toEqual(['Write docs', 'Say "hi"']);
    expect(notes.map((n) => n.color.name)).toEqual(['Orange', 'Green']);
  });
  it('reads a plain column, skipping a column-name header', () => {
    const { shape, notes } = parseStickyCsv(fixture('plain-notes.csv'));
    expect(shape).toBe('plain');
    expect(notes.map((n) => n.text)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(new Set(notes.map((n) => n.color.name))).toEqual(new Set(['Yellow']));
  });
  it('keeps the first line of a plain column that is no column name', () => {
    expect(parseStickyCsv('Buy milk\nCall Sam').notes.map((n) => n.text)).toEqual([
      'Buy milk',
      'Call Sam',
    ]);
  });
  it('refuses an unknown header, an empty file and too many notes', () => {
    expect(codeOf(() => parseStickyCsv(fixture('unknown.csv')))).toBe('unknown');
    expect(codeOf(() => parseStickyCsv(''))).toBe('empty');
    expect(codeOf(() => parseStickyCsv('Content,Color\n,red'))).toBe('empty');
    const rows = (n: number) => `Text\n${Array.from({ length: n }, (_, i) => `n${i}`).join('\n')}`;
    expect(parseStickyCsv(rows(MAX_CSV_NOTES)).notes).toHaveLength(MAX_CSV_NOTES);
    expect(codeOf(() => parseStickyCsv(rows(MAX_CSV_NOTES + 1)))).toBe('tooMany');
  });
});

describe('detectShape', () => {
  it('finds the text and color columns case-insensitively', () => {
    expect(detectShape(['Id', 'CONTENT', 'Colour'])).toEqual({ shape: 'miro', text: 1, color: 2 });
    expect(detectShape(['a', 'b'])).toBeNull();
  });
});

describe('nearestStickyColor', () => {
  it('maps hex, rgb and names to the nearest sticky color', () => {
    expect(nearestStickyColor('#3366ff').name).toBe('Blue');
    expect(nearestStickyColor('rgb(240, 20, 20)').name).toBe('Red');
    expect(nearestStickyColor('light_green').name).toBe('Green');
    expect(nearestStickyColor('#f00').name).toBe('Red');
    expect(nearestStickyColor('nonsense').name).toBe('Yellow');
    expect(nearestStickyColor('').name).toBe('Yellow');
  });
});

describe('layout', () => {
  it('puts the notes in a grid around the center', () => {
    const centers = gridCenters(4, { x: 1000, y: 500 });
    expect(centers).toHaveLength(4);
    expect(centers.reduce((s, c) => s + c.x, 0) / 4).toBeCloseTo(1000);
    expect(centers.reduce((s, c) => s + c.y, 0) / 4).toBeCloseTo(500);
    expect(centers[1].x - centers[0].x).toBeGreaterThan(STICKY_SIZE.width);
  });
  it('makes a note with its text per row', () => {
    const elements = layoutNotes(
      [
        { text: 'A', color: nearestStickyColor('red') },
        { text: 'B', color: nearestStickyColor('blue') },
      ],
      { x: 0, y: 0 },
    );
    expect(elements.filter((e) => e.type === 'rectangle')).toHaveLength(2);
    expect(
      elements.filter((e) => e.type === 'text').map((e) => (e as { text: string }).text),
    ).toEqual(['A', 'B']);
  });
});
