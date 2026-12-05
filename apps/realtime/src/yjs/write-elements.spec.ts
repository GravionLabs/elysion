import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  ElementsRejectedError,
  encodeWrites,
  isOrderKey,
  keyAfter,
  planElementsWrite,
} from './write-elements.js';

type Stored = Record<string, unknown>;

const rect = (id: string, overrides: Stored = {}): Stored => ({
  id,
  type: 'rectangle',
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  version: 3,
  versionNonce: 7,
  isDeleted: false,
  index: 'a0',
  seed: 11,
  ...overrides,
});

function docWith(elements: Stored[], files: string[] = []): Y.Doc {
  const doc = new Y.Doc();
  for (const element of elements) doc.getMap('elements').set(element.id as string, element);
  for (const id of files) doc.getMap('files').set(id, { mimeType: 'image/png', created: 1 });
  return doc;
}

function rejection(run: () => unknown): ElementsRejectedError {
  try {
    run();
  } catch (error) {
    if (error instanceof ElementsRejectedError) return error;
    throw error;
  }
  throw new Error('expected a rejection');
}

describe('planElementsWrite', () => {
  it('completes a new element with the defaults of Excalidraw and puts it on top of the board', () => {
    const doc = docWith([rect('old', { index: 'a5' })]);

    const plan = planElementsWrite(doc, 'merge', [
      { id: 'n1', type: 'text', x: 5, y: 6, text: 'Hello' },
      { id: 'n2', type: 'arrow', width: 40, height: 20 },
    ]);

    expect(plan.result).toEqual({ changed: 2, deleted: 0 });
    const text = plan.writes.get('n1')!;
    expect(text).toMatchObject({
      type: 'text',
      x: 5,
      y: 6,
      text: 'Hello',
      originalText: 'Hello',
      fontSize: 20,
      strokeColor: '#1e1e1e',
      isDeleted: false,
      version: 1,
      index: 'a6',
    });
    expect(typeof text.versionNonce).toBe('number');
    expect(typeof text.updated).toBe('number');
    expect(plan.writes.get('n2')).toMatchObject({
      points: [
        [0, 0],
        [40, 20],
      ],
      endArrowhead: 'arrow',
      index: 'a7',
    });
  });

  it('merges a change field by field and writes it with a version above the live one', () => {
    const doc = docWith([rect('a', { version: 9, x: 1 })]);

    const plan = planElementsWrite(doc, 'merge', [{ id: 'a', x: 50, version: 1 }]);

    expect(plan.writes.get('a')).toMatchObject({
      type: 'rectangle',
      x: 50,
      width: 10,
      index: 'a0',
      version: 10,
    });
    expect(plan.result).toEqual({ changed: 1, deleted: 0 });
  });

  it('deletes with isDeleted and skips what would not change', () => {
    const doc = docWith([rect('a'), rect('b', { index: 'a1' }), rect('gone', { isDeleted: true })]);

    const plan = planElementsWrite(doc, 'merge', [
      { id: 'a', isDeleted: true },
      { id: 'b', x: 0 },
      { id: 'gone', isDeleted: true },
      { id: 'never', type: 'rectangle', isDeleted: true },
    ]);

    expect([...plan.writes.keys()]).toEqual(['a']);
    expect(plan.writes.get('a')).toMatchObject({ isDeleted: true, version: 4 });
    expect(plan.result).toEqual({ changed: 0, deleted: 1 });
  });

  it('replaces the board: the elements of the body are written whole, the others are deleted', () => {
    const doc = docWith([rect('a', { x: 1, strokeColor: '#ff0000' }), rect('b', { index: 'a1' })]);

    const plan = planElementsWrite(doc, 'replace', [{ id: 'a', type: 'rectangle', x: 2 }]);

    expect(plan.writes.get('a')).toMatchObject({
      x: 2,
      strokeColor: '#1e1e1e',
      index: 'a0',
      seed: 11,
      version: 4,
    });
    expect(plan.writes.get('b')).toMatchObject({ isDeleted: true, version: 4 });
    expect(plan.result).toEqual({ changed: 1, deleted: 1 });
  });

  it('leaves an element alone that the replacement has unchanged (a read, then a write of it)', () => {
    const doc = docWith([]);
    const first = planElementsWrite(doc, 'merge', [{ id: 'a', type: 'rectangle', x: 4 }]);
    Y.applyUpdate(doc, encodeWrites(doc, first.writes));
    const unchanged = { ...(doc.getMap('elements').get('a') as Stored), version: 1, updated: 3 };

    const plan = planElementsWrite(doc, 'replace', [unchanged]);

    expect(plan.writes.size).toBe(0);
  });

  it.each([
    ['no list', { id: 'a' }, 'must be a list'],
    ['no object', ['a'], 'must be an object'],
    ['a bad id', [{ id: 'a b', type: 'rectangle' }], '.id must be'],
    ['an unknown type', [{ id: 'a', type: 'iframe' }], '.type must be one of'],
    ['no type for a new element', [{ id: 'a', x: 1 }], '.type must be one of'],
    ['a number as text', [{ id: 'a', type: 'rectangle', x: '1' }], 'x must be a number'],
    ['a color as a number', [{ id: 'a', type: 'rectangle', strokeColor: 1 }], 'strokeColor must'],
    ['bad points', [{ id: 'a', type: 'line', points: [[0]] }], 'points must'],
    ['a script link', [{ id: 'a', type: 'rectangle', link: 'javascript:alert(1)' }], 'link'],
    ['a bad index', [{ id: 'a', type: 'rectangle', index: 'a10' }], 'index'],
    [
      'an id twice',
      [
        { id: 'a', type: 'rectangle' },
        { id: 'a', type: 'rectangle' },
      ],
      'twice',
    ],
    ['an image of no file of the board', [{ id: 'i', type: 'image', fileId: 'nope' }], 'fileId'],
  ])('refuses %s', (_name, input, message) => {
    const error = rejection(() => planElementsWrite(docWith([]), 'merge', input));
    expect(error.reason).toBe('invalid');
    expect(error.message).toContain(message);
  });

  it('refuses to change the type of an element', () => {
    const error = rejection(() =>
      planElementsWrite(docWith([rect('a')]), 'merge', [{ id: 'a', type: 'ellipse' }]),
    );
    expect(error.message).toContain('type of an element cannot change');
  });

  it('takes an image of a file the board has', () => {
    const plan = planElementsWrite(docWith([], ['f1']), 'merge', [
      { id: 'i', type: 'image', fileId: 'f1', width: 10, height: 10 },
    ]);
    expect(plan.writes.get('i')).toMatchObject({ fileId: 'f1', status: 'saved', scale: [1, 1] });
  });

  it('refuses a write that takes the board over the element limit, but not one that removes elements', () => {
    const doc = docWith([rect('a'), rect('b', { index: 'a1' })]);

    const error = rejection(() =>
      planElementsWrite(doc, 'merge', [{ id: 'c', type: 'rectangle' }], 2),
    );
    expect(error.reason).toBe('limit');
    expect(planElementsWrite(doc, 'merge', [{ id: 'a', isDeleted: true }], 2).result.deleted).toBe(
      1,
    );
    expect(
      rejection(() =>
        planElementsWrite(doc, 'replace', [{ id: 'x', type: 'rectangle' }, { id: 'y' }], 1),
      ).reason,
    ).toBe('limit');
  });
});

describe('encodeWrites', () => {
  it('is an update that brings the live document to the planned state without touching it before', () => {
    const doc = docWith([rect('a')]);
    const plan = planElementsWrite(doc, 'merge', [{ id: 'a', x: 99 }]);

    const update = encodeWrites(doc, plan.writes);

    expect((doc.getMap('elements').get('a') as Stored).x).toBe(0);
    Y.applyUpdate(doc, update);
    expect((doc.getMap('elements').get('a') as Stored).x).toBe(99);
  });
});

describe('fractional indices', () => {
  it.each([
    [null, 'a0'],
    ['a0', 'a1'],
    ['a9', 'aA'],
    ['az', 'b00'],
    ['a0V', 'a1'],
    ['Zz', 'a0'],
    ['b0z', 'b10'],
  ])('after %s comes %s', (key, next) => {
    expect(keyAfter(key)).toBe(next);
    expect(isOrderKey(next)).toBe(true);
  });

  it.each(['', 'a', 'a10', 'a00', '!0', `A${'0'.repeat(26)}`])('%s is no index', (key) => {
    expect(isOrderKey(key)).toBe(false);
  });
});
