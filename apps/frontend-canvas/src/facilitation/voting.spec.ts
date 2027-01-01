import { describe, expect, it } from 'vitest';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import {
  type ApiVoting,
  NO_VOTING,
  elementLabel,
  snapshotOf,
  tally,
  votableSelection,
  voteTarget,
} from './voting';

const note = (id: string, text: string, extra = {}) => ({ id, type: 'text', text, ...extra });

describe('elementLabel', () => {
  it('uses the text of a text element, clipped', () => {
    expect(elementLabel(note('a', '  Hello \n world '), [])).toBe('Hello world');
    expect(elementLabel(note('a', 'x'.repeat(100)), []).length).toBe(58);
  });

  it('uses the text bound to a shape, else the type', () => {
    const text = note('t', 'Idea');
    const shape = { id: 's', type: 'rectangle', boundElements: [{ id: 't', type: 'text' }] };
    expect(elementLabel(shape, [shape, text])).toBe('Idea');
    expect(elementLabel({ id: 'r', type: 'ellipse' }, [])).toBe('ellipse');
  });
});

/** A 100 by 100 element at (x, 0). */
const shape = (id: string, type: string, x = 0, extra = {}) =>
  ({
    id,
    type,
    x,
    y: 0,
    width: 100,
    height: 100,
    angle: 0,
    isDeleted: false,
    ...extra,
  }) as unknown as ExcalidrawElement;

describe('votableSelection', () => {
  const elements = [
    shape('note', 'rectangle'),
    shape('inside', 'text', 0, { containerId: 'note' }),
    shape('free', 'text'),
    shape('picture', 'image'),
    shape('area', 'frame'),
    shape('line', 'line'),
    shape('arrow', 'arrow'),
    shape('drawing', 'freedraw'),
    shape('gone', 'rectangle', 0, { isDeleted: true }),
  ];

  it('keeps what can take votes: no lines, arrows, drawings, text inside a shape or deleted elements', () => {
    const all = Object.fromEntries(elements.map((element) => [element.id, true]));

    expect(votableSelection(elements, all)).toEqual(['note', 'free', 'picture', 'area']);
  });

  it('leaves out what is not selected', () => {
    expect(votableSelection(elements, { free: true, picture: false })).toEqual(['free']);
    expect(votableSelection(elements, {})).toEqual([]);
  });
});

describe('voteTarget', () => {
  const at = (x: number) => ({ x, y: 50 });
  const elements = [shape('a', 'rectangle'), shape('b', 'rectangle', 200)];

  it('is the element under the click, whichever it is, when the voting is not limited', () => {
    expect(voteTarget(elements, at(50), 1, null)?.id).toBe('a');
    expect(voteTarget(elements, at(250), 1, null)?.id).toBe('b');
    expect(voteTarget(elements, at(150), 1, null)).toBeUndefined();
  });

  it('is only an element of the list in a limited voting', () => {
    expect(voteTarget(elements, at(50), 1, ['a'])?.id).toBe('a');
    expect(voteTarget(elements, at(250), 1, ['a'])).toBeUndefined();
  });

  it('is nothing when another element covers the one of the list', () => {
    const covered = [shape('a', 'rectangle'), shape('cover', 'ellipse')];

    expect(voteTarget(covered, at(50), 1, ['a'])).toBeUndefined();
  });

  it('looks through a frame that is not in the list, which lies above what it holds', () => {
    const framed = [shape('a', 'rectangle'), shape('area', 'frame')];

    expect(voteTarget(framed, at(50), 1, ['a'])?.id).toBe('a');
    expect(voteTarget(framed, at(50), 1, ['area'])?.id).toBe('area');
  });
});

describe('tally', () => {
  const elements = [note('a', 'Alpha'), note('b', 'Beta'), note('c', 'Gamma', { isDeleted: true })];

  it('ranks by count, then label, and leaves out deleted and unknown elements', () => {
    const result = [
      { elementId: 'b', count: 2 },
      { elementId: 'a', count: 2 },
      { elementId: 'c', count: 9 },
      { elementId: 'gone', count: 4 },
    ];

    expect(tally(result, elements)).toEqual([
      { elementId: 'a', count: 2, label: 'Alpha' },
      { elementId: 'b', count: 2, label: 'Beta' },
    ]);
  });

  it('keeps the voters of a named voting', () => {
    const voters = [{ id: 'u1', name: 'Ada' }];

    expect(tally([{ elementId: 'a', count: 1, voters }], elements)[0].voters).toEqual(voters);
  });
});

describe('snapshotOf', () => {
  const base: ApiVoting = {
    id: 'v1',
    name: 'Pick',
    votesPerPerson: 3,
    status: 'open',
    named: false,
    startedBy: { id: 'u1', name: 'Ada' },
    myVotes: 2,
    myElementVotes: { a: 2 },
  };

  it('is empty without a voting', () => {
    expect(snapshotOf(null, [])).toBe(NO_VOTING);
  });

  it('shows an open voting with the own dots and no result', () => {
    const snapshot = snapshotOf({ ...base, result: [{ elementId: 'a', count: 5 }] }, []);

    expect(snapshot.openSessionId).toBe('v1');
    expect(snapshot.own).toEqual({ a: 2 });
    expect(snapshot.view).toMatchObject({ status: 'open', myVotes: 2, named: false });
    expect(snapshot.view?.tally).toBeUndefined();
  });

  it('tells the elements a voting is limited to only while it is open', () => {
    const elementIds = ['a', 'b'];

    expect(snapshotOf({ ...base, elementIds }, []).elementIds).toEqual(['a', 'b']);
    expect(snapshotOf({ ...base, status: 'closed', elementIds }, []).elementIds).toBeNull();
  });

  it.each([undefined, null, []])('is not limited when the server says %s', (elementIds) => {
    expect(snapshotOf({ ...base, elementIds }, []).elementIds).toBeNull();
  });

  it('shows a closed voting with its tally and no dots', () => {
    const closed: ApiVoting = {
      ...base,
      status: 'closed',
      result: [{ elementId: 'a', count: 5 }],
    };

    const snapshot = snapshotOf(closed, [note('a', 'Alpha')]);

    expect(snapshot.openSessionId).toBeNull();
    expect(snapshot.own).toEqual({});
    expect(snapshot.view?.tally).toEqual([{ elementId: 'a', count: 5, label: 'Alpha' }]);
  });
});
