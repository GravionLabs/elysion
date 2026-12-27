import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { fileReferences } from './file-references.js';

const image = (fileId: unknown, extra: object = {}) => ({ type: 'image', fileId, ...extra });

describe('fileReferences (ADR 0039)', () => {
  const docWith = (...elements: unknown[]) => {
    const doc = new Y.Doc();
    elements.forEach((element, i) => doc.getMap('elements').set(`e${i}`, element));
    return doc;
  };

  it('names the files of the live image elements, sorted and once', () => {
    const doc = docWith(
      image('file-bbbb'),
      image('file-aaaa'),
      image('file-aaaa'),
      image('file-gone', { isDeleted: true }),
      { type: 'rectangle', fileId: 'file-cccc' },
    );
    doc.getMap('files').set('file-dddd', {});

    expect(fileReferences(doc)).toEqual(['file-aaaa', 'file-bbbb']);
  });

  it('is empty, not null, for a board whose images are all gone', () => {
    expect(fileReferences(docWith(image('file-gone', { isDeleted: true })))).toEqual([]);
    const doc = docWith();
    doc.getMap('files').set('file-aaaa', {});
    expect(fileReferences(doc)).toEqual([]);
  });

  it('is null for a board that never had a file', () => {
    expect(fileReferences(docWith({ type: 'rectangle' }, 'junk', null))).toBeNull();
  });

  it('leaves out what cannot name a stored file', () => {
    expect(fileReferences(docWith(image(null), image('short'), image('has space in it')))).toEqual(
      [],
    );
  });
});
