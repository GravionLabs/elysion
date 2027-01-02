import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { restoreChanges } from './restore-board';

type Values = Record<string, unknown>;

const rect = (version: number, more: Values = {}) => ({
  type: 'rectangle',
  x: 0,
  version,
  versionNonce: 7,
  updated: 1,
  isDeleted: false,
  ...more,
});

function stateOf(elements: Values, files: Values = {}, session: Values = {}): Uint8Array {
  const doc = new Y.Doc();
  for (const [map, values] of Object.entries({ elements, files, session })) {
    for (const [id, value] of Object.entries(values)) doc.getMap(map).set(id, value);
  }
  return Y.encodeStateAsUpdate(doc);
}

/** The board after the changes reached it, as an open canvas or the stored document takes them. */
function restored(live: Uint8Array | null, version: Uint8Array) {
  const doc = new Y.Doc();
  if (live) Y.applyUpdate(doc, live);
  Y.applyUpdate(doc, restoreChanges(live, version, 1000));
  const read = (map: string) => doc.getMap(map).toJSON() as Record<string, Values>;
  return { elements: read('elements'), files: read('files'), session: read('session') };
}

describe('restoreChanges', () => {
  it('gives a changed element the content of the version, above the live version number', () => {
    const { elements } = restored(
      stateOf({ a: rect(9, { x: 500 }) }),
      stateOf({ a: rect(2, { x: 10 }) }),
    );

    expect(elements['a']).toMatchObject({ x: 10, isDeleted: false, version: 10, updated: 1000 });
  });

  it('brings back an element that was removed after the version', () => {
    const { elements } = restored(
      stateOf({ a: rect(6, { isDeleted: true }) }),
      stateOf({ a: rect(2) }),
    );

    expect(elements['a']).toMatchObject({ isDeleted: false, version: 7 });
  });

  it('removes an element that was added after the version', () => {
    const { elements } = restored(stateOf({ a: rect(3), b: rect(4) }), stateOf({ a: rect(3) }));

    expect(elements['b']).toMatchObject({ isDeleted: true, version: 5 });
  });

  it('leaves an element alone that differs only in what every write changes', () => {
    const { elements } = restored(
      stateOf({ a: rect(3) }),
      stateOf({ a: rect(99, { versionNonce: 1, updated: 5 }) }),
    );

    expect(elements['a']).toEqual(rect(3));
  });

  it('puts the version on a board that has nothing, without what was deleted in it', () => {
    const { elements } = restored(
      null,
      stateOf({ a: rect(1), ghost: rect(1, { isDeleted: true }) }),
    );

    expect(Object.keys(elements)).toEqual(['a']);
  });

  it('adds the files of the images in the version, and keeps the other files and the timer', () => {
    const image = (fileId: string, isDeleted = false) =>
      rect(1, { type: 'image', fileId, isDeleted });
    const { files, session } = restored(
      stateOf({}, { current: { mimeType: 'image/png' } }, { timer: 'running' }),
      stateOf(
        { a: image('used'), b: image('gone', true) },
        { used: { mimeType: 'image/jpeg' }, gone: { mimeType: 'image/jpeg' } },
        { timer: 'stopped' },
      ),
    );

    expect(Object.keys(files).sort()).toEqual(['current', 'used']);
    expect(session).toEqual({ timer: 'running' });
  });
});
