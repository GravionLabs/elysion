import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import {
  DEFAULT_STICKY_COLOR,
  STICKY_COLORS,
  STICKY_SIZE,
  createStickyNote,
  type StickyColor,
} from './sticky-note';

/** The most notes one import puts on the board. */
export const MAX_CSV_NOTES = 500;

/** The shapes of CSV the import knows, recognized by the header row. */
export type CsvShape = 'miro' | 'mural' | 'plain';

export interface CsvNote {
  text: string;
  color: StickyColor;
}

export type CsvImportErrorCode = 'unknown' | 'empty' | 'tooMany';

/** A file that cannot be imported; the canvas turns the code into a (translated) notice. */
export class CsvImportError extends Error {
  constructor(readonly code: CsvImportErrorCode) {
    super(code);
    this.name = 'CsvImportError';
  }
}

/** RFC 4180 parsing (quoted fields, doubled quotes, line breaks inside quotes); `,`, `;` or a tab separates, taken from the header line. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '');
  const firstLine = text.split(/\r\n|\n|\r/, 1)[0] ?? '';
  // A header line without any of them is a one-column file: no delimiter, each whole line is one field.
  const found = [',', ';', '\t'].reduce((best, candidate) =>
    count(firstLine, candidate) > count(firstLine, best) ? candidate : best,
  );
  const delimiter = count(firstLine, found) > 0 ? found : null;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else field += char;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function count(text: string, char: string): number {
  return text.split(char).length - 1;
}

const norm = (cell: string) =>
  cell
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');

// Miro's export names the note's words "Content" (with "Type", "Color", "Tags" next to it); Mural's names them "Text" or "Sticky note".
const MIRO_TEXT = ['content', 'sticky note content'];
const MURAL_TEXT = ['text', 'sticky note', 'sticky note text', 'note', 'note text'];
const PLAIN_TEXT = [...MIRO_TEXT, ...MURAL_TEXT, 'title', 'idea'];
const COLOR = [
  'color',
  'colour',
  'sticky color',
  'sticky colour',
  'fill color',
  'background color',
];

/** Which shape the header row is, and where the text and the color are; `null` for a header that is none of them. */
export function detectShape(
  header: readonly string[],
): { shape: CsvShape; text: number; color: number } | null {
  const names = header.map(norm);
  const at = (candidates: readonly string[]) => names.findIndex((n) => candidates.includes(n));
  const color = at(COLOR);
  const miro = at(MIRO_TEXT);
  if (miro >= 0) return { shape: 'miro', text: miro, color };
  const mural = at(MURAL_TEXT);
  if (mural >= 0) return { shape: 'mural', text: mural, color };
  return null;
}

const NAMED: Readonly<Record<string, string>> = {
  yellow: '#eab308',
  gold: '#eab308',
  orange: '#f97316',
  red: '#ef4444',
  pink: '#ec4899',
  magenta: '#ec4899',
  purple: '#8b5cf6',
  violet: '#8b5cf6',
  blue: '#3b82f6',
  cyan: '#14b8a6',
  teal: '#14b8a6',
  green: '#22c55e',
  lime: '#22c55e',
};

function rgbOf(hex: string): [number, number, number] {
  return [1, 3, 5].map((o) => parseInt(hex.slice(o, o + 2), 16)) as [number, number, number];
}

/** The sticky color nearest to a color cell (hex, `rgb(...)` or a name such as `light_yellow`); yellow when it is none of them. */
export function nearestStickyColor(value: string): StickyColor {
  const raw = value.trim().toLowerCase();
  let hex: string | undefined;
  const short = /^#?([0-9a-f]{3})$/.exec(raw);
  const long = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(raw);
  const rgb = /^rgba?\(\s*(\d{1,3})\D+(\d{1,3})\D+(\d{1,3})/.exec(raw);
  if (long?.[1]) hex = `#${long[1]}`;
  else if (short?.[1])
    hex = `#${short[1]
      .split('')
      .map((c) => c + c)
      .join('')}`;
  else if (rgb)
    hex = `#${[rgb[1], rgb[2], rgb[3]]
      .map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0'))
      .join('')}`;
  else {
    const word = raw.split(/[\s_-]+/).find((w) => w in NAMED);
    if (word) hex = NAMED[word];
  }
  if (!hex) return DEFAULT_STICKY_COLOR;
  const [r, g, b] = rgbOf(hex);
  let best: StickyColor = DEFAULT_STICKY_COLOR;
  let bestDistance = Infinity;
  for (const color of STICKY_COLORS) {
    const [cr, cg, cb] = rgbOf(color.hex);
    const distance = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
    if (distance < bestDistance) {
      best = color;
      bestDistance = distance;
    }
  }
  return best;
}

/** The notes of a CSV text. Throws `CsvImportError`: `unknown` header, `empty` (no note) or `tooMany` (over 500). */
export function parseStickyCsv(input: string): { shape: CsvShape; notes: CsvNote[] } {
  const rows = parseCsv(input);
  const header = rows[0];
  if (!header) throw new CsvImportError('empty');

  let shape: CsvShape;
  let textColumn: number;
  let colorColumn: number;
  let body: string[][];
  const detected = detectShape(header);
  if (detected) {
    ({ shape, text: textColumn, color: colorColumn } = detected);
    body = rows.slice(1);
  } else if (header.length === 1) {
    // A plain list: one note per line. A first line that is a column name ("Idea") is not a note.
    shape = 'plain';
    textColumn = 0;
    colorColumn = -1;
    body = PLAIN_TEXT.includes(norm(header[0] ?? '')) ? rows.slice(1) : rows;
  } else throw new CsvImportError('unknown');

  const notes: CsvNote[] = [];
  for (const row of body) {
    const text = (row[textColumn] ?? '').trim();
    if (text === '') continue;
    if (notes.length === MAX_CSV_NOTES) throw new CsvImportError('tooMany');
    notes.push({
      text,
      color: colorColumn >= 0 ? nearestStickyColor(row[colorColumn] ?? '') : DEFAULT_STICKY_COLOR,
    });
  }
  if (notes.length === 0) throw new CsvImportError('empty');
  return { shape, notes };
}

const GAP = 24;

/** Where the notes go: a grid, about as wide as tall, centered on `center`; the centers of the notes in row order. */
export function gridCenters(
  total: number,
  center: { x: number; y: number },
): { x: number; y: number }[] {
  const columns = Math.max(1, Math.ceil(Math.sqrt(total)));
  const rows = Math.ceil(total / columns);
  const stepX = STICKY_SIZE.width + GAP;
  const stepY = STICKY_SIZE.height + GAP;
  const left = center.x - ((columns - 1) * stepX) / 2;
  const top = center.y - ((rows - 1) * stepY) / 2;
  return Array.from({ length: total }, (_, i) => ({
    x: left + (i % columns) * stepX,
    y: top + Math.floor(i / columns) * stepY,
  }));
}

/** The sticky notes (rectangle and text each) of `notes`, in a grid around `center`. */
export function layoutNotes(
  notes: readonly CsvNote[],
  center: { x: number; y: number },
): ExcalidrawElement[] {
  const centers = gridCenters(notes.length, center);
  return notes.flatMap((note, i) => {
    const at = centers[i];
    return at ? [...createStickyNote(note.color, at, note.text)] : [];
  });
}
