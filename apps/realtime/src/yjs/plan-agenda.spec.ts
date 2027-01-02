import { describe, expect, it } from 'vitest';
import { planAgenda } from './plan-agenda.js';
import { ElementsRejectedError } from './write-elements.js';

const item = (overrides: Record<string, unknown> = {}) => ({
  id: 'i1',
  title: 'Collect',
  durationMin: 10,
  frameId: 'frame1',
  ...overrides,
});

describe('planAgenda', () => {
  it('makes every item pending, whatever run the file says, and keeps its frame', () => {
    expect(
      planAgenda([item({ state: 'done', spentMs: 5_000, startedAt: 1, extra: true })]),
    ).toEqual([
      {
        id: 'i1',
        title: 'Collect',
        durationMin: 10,
        frameId: 'frame1',
        state: 'pending',
        spentMs: 0,
        startedAt: null,
      },
    ]);
  });

  it.each([
    ['a duration below a minute', { durationMin: 0 }, { durationMin: 1 }],
    ['a duration over a day', { durationMin: 5_000 }, { durationMin: 1_440 }],
    ['a duration with a fraction', { durationMin: 7.6 }, { durationMin: 8 }],
    ['a long title', { title: ` ${'x'.repeat(300)}` }, { title: 'x'.repeat(200) }],
    ['a frame that is no id', { frameId: 7 }, { frameId: null }],
    ['an empty frame', { frameId: '' }, { frameId: null }],
  ])('brings %s within the limits', (_name, given, expected) => {
    expect(planAgenda([item(given)])).toEqual([expect.objectContaining(expected)]);
  });

  it('leaves out what is no item and an id that comes again', () => {
    const broken = [
      null,
      'text',
      item({ id: '' }),
      item({ id: 3 }),
      item({ title: undefined }),
      item({ durationMin: '10' }),
    ];

    const items = planAgenda([...broken, item(), item({ title: 'Again' })]);

    expect(items.map(({ id, title }) => [id, title])).toEqual([['i1', 'Collect']]);
  });

  it('keeps the first 100 items', () => {
    const items = planAgenda(Array.from({ length: 101 }, (_, i) => item({ id: `i${i}` })));

    expect(items).toHaveLength(100);
    expect(items.at(-1)?.id).toBe('i99');
  });

  it.each([null, {}, 'agenda'])('refuses %j, which is no list', (input) => {
    expect(() => planAgenda(input)).toThrow(ElementsRejectedError);
  });
});
