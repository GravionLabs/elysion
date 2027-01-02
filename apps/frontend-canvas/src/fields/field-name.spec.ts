import { describe, expect, it } from 'vitest';
import {
  checkName,
  fieldTarget,
  MAX_NAME_LENGTH,
  nameTaken,
  readName,
  withName,
  withoutName,
} from './field-name';

const element = (id: string, type = 'rectangle', rest: Record<string, unknown> = {}) => ({
  id,
  type,
  ...rest,
});
const select = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, true]));

describe('fieldTarget', () => {
  it('takes exactly one rectangle, ellipse, diamond, frame or text', () => {
    for (const type of ['rectangle', 'ellipse', 'diamond', 'frame', 'text']) {
      expect(fieldTarget([element('a', type)], select('a'))?.id).toBe('a');
    }
  });

  it('takes nothing else, nothing at all and not two', () => {
    for (const type of ['arrow', 'line', 'freedraw', 'image']) {
      expect(fieldTarget([element('a', type)], select('a'))).toBeNull();
    }
    const two = [element('a'), element('b')];
    expect(fieldTarget(two, {})).toBeNull();
    expect(fieldTarget(two, select('a', 'b'))).toBeNull();
    expect(fieldTarget(two, { a: false })).toBeNull();
    expect(fieldTarget([element('a', 'rectangle', { isDeleted: true })], select('a'))).toBeNull();
  });

  it('means the shape when it or its own text is selected', () => {
    const scene = [element('box'), element('label', 'text', { containerId: 'box' })];
    for (const ids of [['box'], ['label'], ['box', 'label']]) {
      expect(fieldTarget(scene, select(...ids))?.id).toBe('box');
    }
  });

  it('does not take the label of a connector', () => {
    const scene = [element('line', 'arrow'), element('label', 'text', { containerId: 'line' })];
    expect(fieldTarget(scene, select('label'))).toBeNull();
  });
});

describe('the name', () => {
  it('counts only a text as a name', () => {
    expect(readName({ customData: { elysionSlot: 'Goal' } })).toBe('Goal');
    for (const value of [undefined, null, 7, ['a'], {}, '', '  ']) {
      expect(readName({ customData: { elysionSlot: value } })).toBeNull();
    }
    expect(readName({})).toBeNull();
  });

  it('is trimmed, 1 to 120 characters long and otherwise as typed', () => {
    expect(checkName('  Pro / Con  ')).toEqual({ name: 'Pro / Con' });
    expect(checkName('   ')).toEqual({ problem: 'empty' });
    expect(checkName('a'.repeat(MAX_NAME_LENGTH))).toEqual({ name: 'a'.repeat(120) });
    expect(checkName('a'.repeat(121))).toEqual({ problem: 'long' });
    expect(checkName('😀'.repeat(120))).toEqual({ name: '😀'.repeat(120) });
  });

  it('is written beside the other keys, and not again when it is there', () => {
    expect(withName(undefined, 'A')).toEqual({ elysionSlot: 'A' });
    const data = { other: 1, elysionSlot: 'A' };
    expect(withName(data, 'B')).toEqual({ other: 1, elysionSlot: 'B' });
    expect(withName(data, 'A')).toBe(data);
    expect(data.elysionSlot).toBe('A');
  });

  it('leaves the other keys when removed, and no custom data without any', () => {
    expect(withoutName({ other: 1, elysionSlot: 'A' })).toEqual({ other: 1 });
    expect(withoutName({ elysionSlot: 'A' })).toBeUndefined();
    const other = { other: 1 };
    expect(withoutName(other)).toBe(other);
    expect(withoutName(undefined)).toBeUndefined();
  });

  it('is taken when another element has it, whatever the case and the spaces around /', () => {
    const named = (id: string, name: unknown, isDeleted = false) =>
      element(id, 'rectangle', { customData: { elysionSlot: name }, isDeleted });
    const scene = [named('a', 'Start / Stop'), named('b', 'Gone', true), named('c', 7)];
    expect(nameTaken(scene, 'x', 'start/STOP')).toBe(true);
    expect(nameTaken(scene, 'x', ' Start  /Stop ')).toBe(true);
    expect(nameTaken(scene, 'a', 'Start / Stop')).toBe(false);
    expect(nameTaken(scene, 'x', 'Start Stop')).toBe(false);
    expect(nameTaken(scene, 'x', 'Gone')).toBe(false);
    expect(nameTaken(scene, 'x', '')).toBe(false);
  });
});
