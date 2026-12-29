// The comparison of the upgrade test (#1224): what `scripts/fill-stack.mjs verify` calls a difference.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { differences } from '../../scripts/board-content.mjs';

const board = () => ({
  a: { id: 'a', x: 0, groupIds: ['g'], roundness: { type: 3 }, frameId: null },
  b: { id: 'b', x: 120, groupIds: [], roundness: null, frameId: null },
});

describe('differences', () => {
  it('finds none in an equal board, whatever the order of elements and fields', () => {
    const { a, b } = board();
    const reordered = { b, a: Object.fromEntries(Object.entries(a).reverse()) };

    assert.deepEqual(differences(board(), reordered), []);
    assert.deepEqual(differences({}, {}), []);
  });

  it('names the element and the field that changed, also a nested one', () => {
    const actual = board();
    actual.a.roundness = { type: 2 };
    actual.b.x = 121;

    assert.deepEqual(differences(board(), actual), [
      'element a: field "roundness" is {"type":2}, not {"type":3}',
      'element b: field "x" is 121, not 120',
    ]);
  });

  it('names a field that is gone and one that is new', () => {
    const actual = board();
    delete actual.a.frameId;
    actual.b.link = '';

    assert.deepEqual(differences(board(), actual), [
      'element a: field "frameId" is missing, not null',
      'element b: field "link" is "", not missing',
    ]);
  });

  it('names an emptied element field by field', () => {
    assert.deepEqual(differences({ a: { id: 'a', x: 1 } }, { a: {} }), [
      'element a: field "id" is missing, not "a"',
      'element a: field "x" is missing, not 1',
    ]);
  });

  it('names a missing element', () => {
    const { a } = board();

    assert.deepEqual(differences(board(), { a }), ['element b is missing']);
  });

  it('names an element too many', () => {
    const actual = { ...board(), c: { id: 'c' } };

    assert.deepEqual(differences(board(), actual), ['element c is one too many']);
  });
});
