import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { FileReferenceReporter } from '../persistence/file-reference-reporter.js';
import { InMemoryDocumentStore } from '../persistence/in-memory-document-store.js';
import { inertDocumentRelay } from '../testing/fake-document-relay.js';
import type { PresenceRelay } from '../presence/presence-relay.js';
import { YjsRoomRegistry } from './yjs-room-registry.js';

const OPTIONS = {
  saveDebounceMs: 1_000,
  saveMaxWaitMs: 5_000,
  retryBaseMs: 500,
  retryMaxMs: 4_000,
  evictAfterMs: 10_000,
};

const presence = {
  unsubscribe: vi.fn().mockResolvedValue(undefined),
  recordState: vi.fn().mockResolvedValue(undefined),
  removeState: vi.fn().mockResolvedValue(undefined),
  publish: vi.fn().mockResolvedValue(undefined),
  subscribe: vi.fn().mockResolvedValue(undefined),
  snapshot: vi.fn().mockResolvedValue([]),
} as unknown as PresenceRelay;

const image = (doc: Y.Doc, id: string, fileId: string, isDeleted = false) =>
  doc.getMap('elements').set(id, { type: 'image', fileId, isDeleted });

describe('YjsRoomRegistry file reports (ADR 0039)', () => {
  let store: InMemoryDocumentStore;
  let report: ReturnType<typeof vi.fn>;
  let registry: YjsRoomRegistry;

  const saved = async () => {
    await vi.advanceTimersByTimeAsync(OPTIONS.saveDebounceMs + 1);
    await registry.fileReportsSettled();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    store = new InMemoryDocumentStore();
    report = vi.fn().mockResolvedValue(undefined);
    registry = new YjsRoomRegistry(
      presence,
      store,
      inertDocumentRelay(),
      OPTIONS,
      undefined,
      undefined,
      { report } as unknown as FileReferenceReporter,
    );
  });
  afterEach(() => vi.useRealTimers());

  it('reports the files after a save with the version of the stored document', async () => {
    const room = await registry.getOrLoad('b');
    image(room.doc, 'e', 'file-aaaa');
    await saved();
    image(room.doc, 'e', 'file-aaaa', true);
    await saved();

    expect(report.mock.calls).toEqual([
      ['b', 1, ['file-aaaa']],
      ['b', 2, []],
    ]);
  });

  it('skips a report while the list stays the same', async () => {
    const room = await registry.getOrLoad('b');
    image(room.doc, 'e', 'file-aaaa');
    await saved();
    for (const value of [1, 2]) {
      room.doc.getMap('elements').set('x', value);
      await saved();
    }

    expect(report).toHaveBeenCalledTimes(1);
  });

  it('reports again when another writer saved in between', async () => {
    const room = await registry.getOrLoad('b');
    image(room.doc, 'e', 'file-aaaa');
    await saved();
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(room.doc));
    other.getMap('elements').set('theirs', 1);
    await store.save('b', Y.encodeStateAsUpdate(other), '1');
    room.doc.getMap('elements').set('x', 1);
    await saved();

    expect(report).toHaveBeenLastCalledWith('b', 3, ['file-aaaa']);
    expect(report).toHaveBeenCalledTimes(2);
  });

  it('does not report a board that never had a file', async () => {
    const room = await registry.getOrLoad('b');
    room.doc.getMap('elements').set('x', 1);
    await saved();

    expect(report).not.toHaveBeenCalled();
  });

  it('reports a stored board once when it is loaded, without a change', async () => {
    const doc = new Y.Doc();
    image(doc, 'e', 'file-aaaa');
    await store.save('b', Y.encodeStateAsUpdate(doc), null);

    const room = await registry.getOrLoad('b');
    await registry.getOrLoad('b');
    await registry.fileReportsSettled();
    expect(report.mock.calls).toEqual([['b', 1, ['file-aaaa']]]);

    room.doc.getMap('elements').set('x', 1); // the same list: nothing new to say
    await saved();
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('keeps the save when a report fails, and reports again with the next save', async () => {
    report.mockRejectedValueOnce(new Error('the backend is away'));
    const room = await registry.getOrLoad('b');
    image(room.doc, 'e', 'file-aaaa');
    await saved();
    expect(store.documents.get('b')?.version).toBe(1);

    room.doc.getMap('elements').set('x', 1);
    await saved();

    expect(report.mock.calls).toEqual([
      ['b', 1, ['file-aaaa']],
      ['b', 2, ['file-aaaa']],
    ]);
    expect(store.documents.get('b')?.version).toBe(2);
  });

  it('does not hold up a requested save while the report is under way', async () => {
    let answer: () => void = () => undefined;
    report.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
    const room = await registry.getOrLoad('b');
    image(room.doc, 'e', 'file-aaaa');

    await expect(registry.saveNow('b')).resolves.toBe(true);

    answer();
    await registry.fileReportsSettled();
  });
});
