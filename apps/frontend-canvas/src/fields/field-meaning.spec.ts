import { describe, expect, it } from 'vitest';
import {
  checkNumber,
  MEANING_KINDS,
  MEANING_PARTS,
  meaningTaken,
  meaningText,
  proposedNumber,
  readMeaning,
  withMeaning,
  type FieldMeaning,
} from './field-meaning';

const who: FieldMeaning = { kind: 'action', part: 'who', number: 1 };
const element = (id: string, elysionMeaning: unknown, isDeleted = false) => ({
  id,
  isDeleted,
  customData: { elysionMeaning },
});

describe('field meaning', () => {
  it('has the stored values of each kind and part, which are never renamed', () => {
    expect(MEANING_KINDS).toEqual(['action', 'past-action']);
    expect(MEANING_PARTS).toEqual({
      action: ['what', 'who', 'by-when', 'success'],
      'past-action': ['what', 'who', 'status', 'effect'],
    });
    for (const kind of MEANING_KINDS) {
      for (const part of MEANING_PARTS[kind]) {
        const meaning = { kind, part, number: 5 };
        const customData = withMeaning({ other: 1 }, meaning);
        expect(customData).toEqual({ other: 1, elysionMeaning: meaning });
        expect(readMeaning({ customData })).toEqual(meaning);
      }
    }
  });

  it('reads an unknown or broken value as none', () => {
    for (const value of [
      undefined,
      null,
      'action',
      [],
      {},
      { ...who, kind: 'risk' },
      { ...who, part: 'status' },
      { ...who, part: 'why' },
      { ...who, number: 0 },
      { ...who, number: 101 },
      { ...who, number: 1.5 },
      { ...who, number: '1' },
    ]) {
      expect(readMeaning(element('a', value)), JSON.stringify(value)).toBeNull();
    }
  });

  it('keeps what it cannot read with "None", and replaces it with another meaning', () => {
    const broken = { elysionMeaning: { ...who, kind: 'risk' } };
    expect(withMeaning(broken, null)).toBe(broken);
    expect(withMeaning(broken, who)).toEqual({ elysionMeaning: who });
  });

  it('removes a meaning and leaves the same object when nothing changes', () => {
    expect(withMeaning({ elysionMeaning: who }, null)).toBeUndefined();
    expect(withMeaning({ other: 1, elysionMeaning: who }, null)).toEqual({ other: 1 });
    const same = { elysionMeaning: who };
    expect(withMeaning(same, { ...who })).toBe(same);
    expect(withMeaning(undefined, null)).toBeUndefined();
  });

  it('takes whole numbers from 1 to 100 only', () => {
    expect(['1', ' 42 ', '100'].map(checkNumber)).toEqual([1, 42, 100]);
    expect(['', '0', '101', '-1', '1.5', '1e1', 'x'].map(checkNumber)).toEqual(Array(7).fill(null));
  });

  it('finds another element with the same meaning, part and number', () => {
    const elements = [element('a', who), element('b', { ...who, number: 2 }, true)];
    expect(meaningTaken(elements, 'x', who)).toBe(true);
    expect(meaningTaken(elements, 'a', who)).toBe(false);
    expect(meaningTaken(elements, 'x', { ...who, number: 2 })).toBe(false);
    expect(meaningTaken(elements, 'x', { ...who, part: 'what' })).toBe(false);
    expect(meaningTaken(elements, 'x', { ...who, kind: 'past-action' })).toBe(false);
  });

  it('proposes the lowest number the part does not have yet', () => {
    const elements = [element('a', who), element('b', { ...who, number: 3 })];
    expect(proposedNumber(elements, 'x', 'action', 'who')).toBe(2);
    expect(proposedNumber(elements, 'a', 'action', 'who')).toBe(1);
    expect(proposedNumber(elements, 'x', 'action', 'what')).toBe(1);
    const all = Array.from({ length: 100 }, (_, i) => element(`e${i}`, { ...who, number: i + 1 }));
    expect(proposedNumber(all, 'x', 'action', 'who')).toBeNull();
  });

  it('is said with kind, number and part', () => {
    const words = {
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
    expect(meaningText(who, words)).toBe('Action 1: Who');
  });
});
