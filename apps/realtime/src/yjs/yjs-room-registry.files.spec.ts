import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import * as Y from 'yjs';
import type {
  FileReferenceReporter,
  FileReportAnswer,
} from '../persistence/file-reference-reporter.js';
import { InMemoryDocumentStore } from '../persistence/in-memory-document-store.js';
import { InMemorySnapshotSource } from '../persistence/snapshot-source.js';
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

const answerOf = (
  snapshotsWithoutFileList: string[] = [],
  removableFileIds: string[] = [],
): FileReportAnswer => ({ snapshotsWithoutFileList, removableFileIds });

const entry = { mimeType: 'image/png', created: 1 };

describe('YjsRoomRegistry file reports (ADR 0039)', () => {
  let store: InMemoryDocumentStore;
  let report: ReturnType<typeof vi.fn>;
  let reportSnapshot: ReturnType<typeof vi.fn>;
  let versions: InMemorySnapshotSource;
  let registry: YjsRoomRegistry;

  const saved = async () => {
    await vi.advanceTimersByTimeAsync(OPTIONS.saveDebounceMs + 1);
    await registry.fileReportsSettled();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    store = new InMemoryDocumentStore();
    report = vi.fn().mockResolvedValue(answerOf());
    reportSnapshot = vi.fn().mockResolvedValue(undefined);
    versions = new InMemorySnapshotSource();
    registry = new YjsRoomRegistry(
      presence,
      store,
      inertDocumentRelay(),
      OPTIONS,
      undefined,
      undefined,
      { report, reportSnapshot } as unknown as FileReferenceReporter,
      versions,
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
      ['b', 1, ['file-aaaa'], []],
      ['b', 2, [], []],
    ]);
  });

  it('reports after every save, also with the same list, to be asked for new versions', async () => {
    const room = await registry.getOrLoad('b');
    image(room.doc, 'e', 'file-aaaa');
    await saved();
    room.doc.getMap('elements').set('x', 1);
    await saved();

    expect(report.mock.calls).toEqual([
      ['b', 1, ['file-aaaa'], []],
      ['b', 2, ['file-aaaa'], []],
    ]);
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

    expect(report).toHaveBeenLastCalledWith('b', 3, ['file-aaaa'], []);
    expect(report).toHaveBeenCalledTimes(2);
  });

  it('reports a board that never had a file, so that its versions get their lists', async () => {
    const room = await registry.getOrLoad('b');
    room.doc.getMap('elements').set('x', 1);
    await saved();

    expect(report.mock.calls).toEqual([['b', 1, [], []]]);
  });

  it('reports a stored board once when it is loaded, without a change', async () => {
    const doc = new Y.Doc();
    image(doc, 'e', 'file-aaaa');
    await store.save('b', Y.encodeStateAsUpdate(doc), null);

    await registry.getOrLoad('b');
    await registry.getOrLoad('b');
    await registry.fileReportsSettled();
    expect(report.mock.calls).toEqual([['b', 1, ['file-aaaa'], []]]);
  });

  it('reports the version a compaction saved, with the lists of the document', async () => {
    registry = new YjsRoomRegistry(
      presence,
      store,
      inertDocumentRelay(),
      { ...OPTIONS, compactAboveBytes: 1_000 },
      undefined,
      undefined,
      { report, reportSnapshot } as unknown as FileReferenceReporter,
      versions,
    );
    const room = await registry.getOrLoad('b');
    image(room.doc, 'e', 'file-aaaa');
    room.doc.getMap('files').set('file-aaaa', entry);
    room.doc.getMap('files').set('file-bbbb', entry);
    for (let i = 0; i < 1_000; i++) room.doc.getMap('elements').set(`x${i % 2}`, i);
    await saved();
    await registry.release(room);
    await vi.advanceTimersByTimeAsync(OPTIONS.evictAfterMs + 1);
    await registry.fileReportsSettled();

    expect(store.documents.get('b')?.version).toBe(2);
    expect(report.mock.calls).toEqual([
      ['b', 1, ['file-aaaa'], ['file-aaaa', 'file-bbbb']],
      ['b', 2, ['file-aaaa'], ['file-aaaa', 'file-bbbb']],
    ]);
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
      ['b', 1, ['file-aaaa'], []],
      ['b', 2, ['file-aaaa'], []],
    ]);
    expect(store.documents.get('b')?.version).toBe(2);
  });

  it('does not hold up a requested save while the report is under way', async () => {
    let answer: () => void = () => undefined;
    report.mockReturnValue(
      new Promise<FileReportAnswer>((resolve) => (answer = () => resolve(answerOf()))),
    );
    const room = await registry.getOrLoad('b');
    image(room.doc, 'e', 'file-aaaa');

    await expect(registry.saveNow('b')).resolves.toBe(true);

    answer();
    await registry.fileReportsSettled();
  });

  const stateOf = (build: (doc: Y.Doc) => void) => {
    const doc = new Y.Doc();
    build(doc);
    return Y.encodeStateAsUpdate(doc);
  };

  /** Loads a stored board whose report the backend answers with `ids`, and waits for the lists. */
  const listed = async (...ids: string[]) => {
    report.mockResolvedValueOnce(answerOf(ids));
    await store.save(
      'b',
      stateOf((doc) => doc.getMap('elements').set('x', 1)),
      null,
    );
    await registry.getOrLoad('b');
    await registry.fileReportsSettled();
  };

  it('stores the list of each version the answer names, after a save', async () => {
    versions.put(
      'b',
      'with',
      stateOf((doc) => {
        image(doc, 'e', 'file-bbbb');
        image(doc, 'f', 'file-aaaa');
        image(doc, 'g', 'file-cccc', true);
      }),
    );
    versions.put(
      'b',
      'without',
      stateOf((doc) => doc.getMap('elements').set('x', 1)),
    );
    report.mockResolvedValueOnce(answerOf(['with', 'without']));
    const room = await registry.getOrLoad('b');
    room.doc.getMap('elements').set('x', 1);
    await saved();

    expect(reportSnapshot.mock.calls).toEqual([
      ['b', 'with', ['file-aaaa', 'file-bbbb']],
      ['b', 'without', []],
    ]);
  });

  it('stores an empty list for a version whose document is missing, with a warning', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    await listed('gone');

    expect(reportSnapshot.mock.calls).toEqual([['b', 'gone', []]]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('gone'));
    warn.mockRestore();
  });

  it('leaves a version that cannot be read unknown and goes on with the others', async () => {
    const whole = new Y.Doc();
    whole.getMap('elements').set('a', 1);
    const before = Y.encodeStateVector(whole);
    image(whole, 'e', 'file-aaaa');
    versions.put('b', 'broken', new Uint8Array([1, 2, 3]));
    // What it builds on is not there: Yjs keeps it aside without an error.
    versions.put('b', 'incomplete', Y.encodeStateAsUpdate(whole, before));
    versions.put('b', 'fine', Y.encodeStateAsUpdate(whole));

    await listed('broken', 'incomplete', 'fine');

    expect(reportSnapshot.mock.calls).toEqual([['b', 'fine', ['file-aaaa']]]);
  });

  it('goes on when a list cannot be stored, and the save stays', async () => {
    reportSnapshot.mockRejectedValueOnce(new Error('the backend is away'));
    report.mockResolvedValueOnce(answerOf(['first', 'second']));
    const room = await registry.getOrLoad('b');
    room.doc.getMap('elements').set('x', 1);
    await saved();

    expect(reportSnapshot.mock.calls.map((call) => call[1])).toEqual(['first', 'second']);
    expect(store.documents.get('b')?.version).toBe(1);
  });

  it('keeps reporting while versions are read, and reads them one run at a time', async () => {
    let answer: () => void = () => undefined;
    reportSnapshot.mockReturnValueOnce(new Promise<void>((resolve) => (answer = resolve)));
    report.mockResolvedValue(answerOf(['first', 'second']));
    const room = await registry.getOrLoad('b');
    for (const value of [1, 2]) {
      room.doc.getMap('elements').set('x', value);
      await vi.advanceTimersByTimeAsync(OPTIONS.saveDebounceMs + 1);
    }

    expect(report).toHaveBeenCalledTimes(2);
    expect(reportSnapshot).toHaveBeenCalledTimes(1);
    answer();
    await registry.fileReportsSettled();
    expect(reportSnapshot).toHaveBeenCalledTimes(2);
  });

  it('reads no further version once the service stops', async () => {
    let answer: () => void = () => undefined;
    reportSnapshot.mockReturnValueOnce(new Promise<void>((resolve) => (answer = resolve)));
    report.mockResolvedValueOnce(answerOf(['first', 'second']));
    const room = await registry.getOrLoad('b');
    room.doc.getMap('elements').set('x', 1);
    await vi.advanceTimersByTimeAsync(OPTIONS.saveDebounceMs + 1);

    await registry.onModuleDestroy();
    answer();
    await registry.fileReportsSettled();

    expect(reportSnapshot.mock.calls.map((call) => call[1])).toEqual(['first']);
  });

  const storedWith = async (build: (doc: Y.Doc) => void) => store.save('b', stateOf(build), null);

  const storedEntries = () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, store.documents.get('b')!.state);
    return [...doc.getMap('files').keys()].sort();
  };

  it('reports the ids of the files map beside those the canvas uses', async () => {
    const room = await registry.getOrLoad('b');
    image(room.doc, 'e', 'file-aaaa');
    room.doc.getMap('files').set('file-bbbb', entry);
    room.doc.getMap('files').set('file-aaaa', entry);
    await saved();

    expect(report.mock.calls).toEqual([['b', 1, ['file-aaaa'], ['file-aaaa', 'file-bbbb']]]);
  });

  it('removes the entries the answer names, tells the clients, saves and reports without them', async () => {
    await storedWith((doc) => {
      doc.getMap('files').set('file-aaaa', entry);
      doc.getMap('files').set('file-bbbb', entry);
    });
    let answer: () => void = () => undefined;
    report.mockReturnValueOnce(
      new Promise<FileReportAnswer>(
        (resolve) => (answer = () => resolve(answerOf([], ['file-aaaa']))),
      ),
    );
    const send = vi.fn();

    const room = await registry.getOrLoad('b');
    room.clients.add({ readyState: 1, OPEN: 1, send } as unknown as WebSocket);
    answer();
    await registry.fileReportsSettled();
    expect([...room.doc.getMap('files').keys()]).toEqual(['file-bbbb']);
    expect(send).toHaveBeenCalledTimes(1);
    await saved();

    expect(storedEntries()).toEqual(['file-bbbb']);
    expect(report).toHaveBeenLastCalledWith('b', 2, [], ['file-bbbb']);
  });

  it('keeps the entry of a file that a live element uses when the answer arrives', async () => {
    await storedWith((doc) => doc.getMap('files').set('file-aaaa', entry));
    let answer: () => void = () => undefined;
    report.mockReturnValueOnce(
      new Promise<FileReportAnswer>(
        (resolve) => (answer = () => resolve(answerOf([], ['file-aaaa']))),
      ),
    );
    const room = await registry.getOrLoad('b');
    image(room.doc, 'e', 'file-aaaa');

    answer();
    await registry.fileReportsSettled();

    expect([...room.doc.getMap('files').keys()]).toEqual(['file-aaaa']);
  });

  it('does not count a deleted image as a use', async () => {
    await storedWith((doc) => {
      image(doc, 'e', 'file-aaaa', true);
      doc.getMap('files').set('file-aaaa', entry);
    });
    report.mockResolvedValueOnce(answerOf([], ['file-aaaa']));

    const room = await registry.getOrLoad('b');
    await registry.fileReportsSettled();

    expect([...room.doc.getMap('files').keys()]).toEqual([]);
  });

  it('changes nothing when the named entry is not there', async () => {
    await storedWith((doc) => doc.getMap('elements').set('x', 1));
    report.mockResolvedValueOnce(answerOf([], ['file-aaaa']));

    await registry.getOrLoad('b');
    await registry.fileReportsSettled();
    await saved();

    expect(store.documents.get('b')?.version).toBe(1);
  });
});
