import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import {
  CommentEventReporter,
  CommentEventsRejectedError,
} from '../persistence/comment-event-reporter.js';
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

function addComment(doc: Y.Doc, threadId: string, messageId: string): void {
  const session = doc.getMap<unknown>('session');
  let comments = session.get('comments') as Y.Map<unknown> | undefined;
  if (!comments) {
    comments = new Y.Map<unknown>();
    session.set('comments', comments);
  }
  const thread = new Y.Map<unknown>();
  comments.set(threadId, thread);
  thread.set('createdAt', 1);
  thread.set('resolved', false);
  const replies = new Y.Array<Y.Map<unknown>>();
  thread.set('replies', replies);
  const message = new Y.Map<unknown>();
  message.set('id', messageId);
  message.set('authorId', 'alice');
  message.set('text', 'hi');
  message.set('createdAt', 5);
  replies.push([message]);
}

describe('YjsRoomRegistry comment events (#963)', () => {
  let store: InMemoryDocumentStore;
  let report: ReturnType<typeof vi.fn>;
  let registry: YjsRoomRegistry;

  beforeEach(() => {
    vi.useFakeTimers();
    store = new InMemoryDocumentStore();
    report = vi.fn().mockResolvedValue(undefined);
    registry = new YjsRoomRegistry(presence, store, inertDocumentRelay(), OPTIONS, undefined, {
      report,
    } as unknown as CommentEventReporter);
  });
  afterEach(() => vi.useRealTimers());

  it('reports the comments a save added, once', async () => {
    const room = await registry.getOrLoad('b');
    addComment(room.doc, 't', 'm1');
    await vi.advanceTimersByTimeAsync(OPTIONS.saveDebounceMs + 1);

    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith('b', [
      expect.objectContaining({
        type: 'comment.created',
        threadId: 't',
        commentId: 'm1',
        authorId: 'alice',
      }),
    ]);

    room.doc.getMap('elements').set('x', 1); // a save without a comment change
    await vi.advanceTimersByTimeAsync(OPTIONS.saveDebounceMs + 1);
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('does not report the comments a board had when it was loaded', async () => {
    const doc = new Y.Doc();
    addComment(doc, 't', 'm1');
    await store.save('b', Y.encodeStateAsUpdate(doc), null);
    const room = await registry.getOrLoad('b');
    room.doc.getMap('elements').set('x', 1);
    await vi.advanceTimersByTimeAsync(OPTIONS.saveDebounceMs + 1);

    expect(report).not.toHaveBeenCalled();
  });

  it('reports the same changes with the next save when reporting failed, and the save still counts', async () => {
    report.mockRejectedValueOnce(new Error('backend down'));
    const room = await registry.getOrLoad('b');
    addComment(room.doc, 't', 'm1');
    await vi.advanceTimersByTimeAsync(OPTIONS.saveDebounceMs + 1);
    expect(store.documents.has('b')).toBe(true);

    room.doc.getMap('elements').set('x', 1);
    await vi.advanceTimersByTimeAsync(OPTIONS.saveDebounceMs + 1);

    expect(report).toHaveBeenCalledTimes(2);
    expect(report.mock.calls[1][1]).toHaveLength(1);
  });

  it('splits a report into chunks of at most 500 events', async () => {
    const room = await registry.getOrLoad('b');
    for (let i = 0; i < 1_100; i++) addComment(room.doc, `t${i}`, `m${i}`);
    await vi.advanceTimersByTimeAsync(OPTIONS.saveDebounceMs + 1);

    expect(report.mock.calls.map((call) => (call[1] as unknown[]).length)).toEqual([500, 500, 100]);
  });

  it('drops changes the backend refused for good instead of sending them again', async () => {
    report.mockRejectedValueOnce(new CommentEventsRejectedError('refused with 400'));
    const room = await registry.getOrLoad('b');
    addComment(room.doc, 't', 'm1');
    await vi.advanceTimersByTimeAsync(OPTIONS.saveDebounceMs + 1);

    addComment(room.doc, 't2', 'm2');
    await vi.advanceTimersByTimeAsync(OPTIONS.saveDebounceMs + 1);

    expect(report).toHaveBeenCalledTimes(2);
    expect(report.mock.calls[1][1]).toHaveLength(1);
  });
});
