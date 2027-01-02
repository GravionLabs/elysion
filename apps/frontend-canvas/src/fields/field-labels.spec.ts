import { describe, expect, it } from 'vitest';
import {
  fieldLabels as labelsOf,
  LABEL_HEIGHT,
  LABEL_MAX_WIDTH,
  MAX_LABELS,
  MEANING_LABEL_MAX_WIDTH,
  THIN_BELOW_ZOOM,
  type LabelView,
} from './field-labels';
import type { MeaningWords } from './field-meaning';

const element = (id: string, name: string | null, x = 0, y = 0, width = 100, height = 60) => ({
  id,
  x,
  y,
  width,
  height,
  angle: 0,
  ...(name === null ? {} : { customData: { elysionSlot: name } }),
});

const view = (change: Partial<LabelView> = {}): LabelView => ({
  scrollX: 0,
  scrollY: 0,
  zoom: 1,
  width: 1000,
  height: 800,
  ...change,
});

/** Whether any two of the labels cover each other. */
const overlapping = (labels: ReturnType<typeof fieldLabels>) =>
  labels.some((a, i) =>
    labels.some(
      (b, j) =>
        i < j &&
        a.x < b.x + b.maxWidth &&
        b.x < a.x + a.maxWidth &&
        Math.abs(a.y - b.y) < LABEL_HEIGHT,
    ),
  );

const words: MeaningWords = {
  kinds: { action: 'Action', 'past-action': 'Past action' },
  parts: {
    what: 'What',
    who: 'Who',
    'by-when': 'By when',
    success: 'Success',
    status: 'Status',
    effect: 'Effect',
  },
};
const fieldLabels = (elements: Parameters<typeof labelsOf>[0], at: LabelView) =>
  labelsOf(elements, at, words);

describe('fieldLabels', () => {
  it('puts a label at the top-left corner of each named element, following view and zoom', () => {
    const elements = [element('a', 'Goal', 100, 50), element('b', null), element('c', '  ')];

    expect(fieldLabels(elements, view())).toEqual([
      { id: 'a', text: 'Goal', x: 100, y: 50, double: false, maxWidth: LABEL_MAX_WIDTH },
    ]);
    expect(fieldLabels(elements, view({ scrollX: 10, scrollY: -20, zoom: 2 }))[0]).toMatchObject({
      x: 220,
      y: 60,
    });
  });

  it('follows the corner of a turned element', () => {
    const turned = { ...element('a', 'Goal', 100, 100, 100, 60), angle: Math.PI };

    const [label] = fieldLabels([turned], view());

    expect(label.x).toBeCloseTo(200);
    expect(label.y).toBeCloseTo(160);
  });

  it('leaves out labels outside the view and elements that are deleted', () => {
    const elements = [
      element('left', 'A', -2000, 10),
      element('below', 'B', 10, 900),
      element('right', 'C', 1001, 10),
      { ...element('gone', 'D', 10, 10), isDeleted: true },
      element('partly', 'E', -20, 10),
    ];

    expect(fieldLabels(elements, view()).map((label) => label.id)).toEqual(['partly']);
  });

  it('marks a name that is on the board more than once, also out of view, ignoring case and spaces', () => {
    const elements = [
      element('a', 'Problem / Solution'),
      element('b', 'problem/solution', 5000, 0),
      element('c', 'Goal', 200, 0),
    ];

    expect(fieldLabels(elements, view()).map((label) => [label.id, label.double])).toEqual([
      ['a', true],
      ['c', false],
    ]);
  });

  /** `count` named elements in a grid of `columns`, `step` scene units apart. */
  const grid = (count: number, columns: number, stepX: number, stepY: number) =>
    Array.from({ length: count }, (_, i) =>
      element(`e${i}`, `Field ${i}`, (i % columns) * stepX, Math.floor(i / columns) * stepY),
    );

  it('draws all labels up to the limit, even those that cover each other', () => {
    expect(fieldLabels(grid(MAX_LABELS, 20, 1, 1), view())).toHaveLength(MAX_LABELS);
  });

  it('draws only labels that can be read when more than the limit would be in view', () => {
    const labels = fieldLabels(grid(MAX_LABELS + 1, 20, 40, 30), view());

    expect(labels.length).toBeGreaterThan(0);
    expect(labels.length).toBeLessThan(MAX_LABELS + 1);
    expect(overlapping(labels)).toBe(false);
  });

  it('draws at most the limit', () => {
    const many = grid(1000, 10, 200, 25);

    expect(fieldLabels(many, view({ width: 2000, height: 2500 }))).toHaveLength(MAX_LABELS);
  });

  it('thins below 30 % zoom, keeping the larger areas', () => {
    const elements = [
      element('small', 'Small', 0, 0),
      element('large', 'Large', 10, 10, 900, 700),
      element('far', 'Far', 2000, 2000),
    ];

    expect(fieldLabels(elements, view({ zoom: THIN_BELOW_ZOOM })).map((l) => l.id)).toEqual([
      'small',
      'large',
      'far',
    ]);
    const labels = fieldLabels(elements, view({ zoom: 0.2 }));
    expect(labels.map((l) => l.id)).toEqual(['large', 'far']);
    expect(overlapping(labels)).toBe(false);
  });

  it('shows a meaning, before the name when there are both, and marks a double meaning', () => {
    const who = { kind: 'action', part: 'who', number: 1 };
    const meant = (id: string, customData: Record<string, unknown>) => ({
      ...element(id, null, 0, Number(id) * 100),
      customData,
    });

    const labels = fieldLabels(
      [
        meant('1', { elysionMeaning: who }),
        meant('2', { elysionSlot: 'Owner', elysionMeaning: who }),
        meant('3', { elysionMeaning: { ...who, number: 2 } }),
        meant('4', { elysionMeaning: { ...who, kind: 'risk' } }),
        meant('5', { elysionSlot: 'Action 1: Who' }),
      ],
      view(),
    );

    expect(labels.map(({ id, text, double }) => [id, text, double])).toEqual([
      ['1', 'Action 1: Who', true],
      ['2', 'Action 1: Who · Owner', true],
      ['3', 'Action 2: Who', false],
      ['5', 'Action 1: Who', false],
    ]);
    expect(labels[0].maxWidth).toBe(MEANING_LABEL_MAX_WIDTH);
    expect(labels[3].maxWidth).toBe(LABEL_MAX_WIDTH);
  });
});
