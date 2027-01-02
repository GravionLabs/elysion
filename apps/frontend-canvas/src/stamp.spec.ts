import { describe, expect, it } from 'vitest';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { DEFAULT_STAMP, STAMPS, createStamp, isStamp } from './stamp';

describe('the stamps', () => {
  it('are these, in this order, with 👍 as the first choice', () => {
    expect(STAMPS.map((stamp) => stamp.emoji).join(' ')).toBe(
      '😀 🙂 😐 🙁 😢 👍 👎 ❤️ ⭐ 🚀 🔥 💡 🎉 ✅ ❓ ⚠️',
    );
    expect(DEFAULT_STAMP.emoji).toBe('👍');
  });
});

describe('createStamp', () => {
  const rocket = STAMPS.find((stamp) => stamp.name === 'Rocket')!;

  it('makes a text of its own with the emoji and the name of the stamp', () => {
    expect(createStamp(rocket, { x: 0, y: 0 })).toMatchObject({
      type: 'text',
      text: '🚀',
      containerId: null,
      customData: { elysionStamp: 'Rocket' },
    });
  });

  it('puts its center at the place, about 48 px high', () => {
    const element = createStamp(rocket, { x: 300, y: -120 });

    expect(element.x + element.width / 2).toBeCloseTo(300);
    expect(element.y + element.height / 2).toBeCloseTo(-120);
    expect(Math.abs(element.height - 48)).toBeLessThanOrEqual(4);
  });
});

describe('isStamp', () => {
  const element = (change: object) =>
    ({ ...createStamp(DEFAULT_STAMP, { x: 0, y: 0 }), ...change }) as ExcalidrawElement;

  it('knows a stamp, also after it went through a file', () => {
    expect(isStamp(JSON.parse(JSON.stringify(element({}))) as ExcalidrawElement)).toBe(true);
  });

  it.each([
    ['a text with the same emoji', { customData: undefined }],
    ['a name that is no stamp', { customData: { elysionStamp: 'Unicorn' } }],
    ['another kind of element', { type: 'rectangle' }],
  ])('does not take %s for one', (_what, change) => {
    expect(isStamp(element(change))).toBe(false);
  });
});
