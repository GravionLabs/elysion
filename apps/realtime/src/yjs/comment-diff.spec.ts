import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { diffComments, summarizeComments } from './comment-diff.js';

/** A thread the way the canvas writes it (apps/frontend-canvas/src/comments/comments.ts). */
function thread(doc: Y.Doc, id: string, messages: [string, string, string][], resolved = false) {
  const session = doc.getMap<unknown>('session');
  let comments = session.get('comments') as Y.Map<unknown> | undefined;
  if (!comments) {
    comments = new Y.Map<unknown>();
    session.set('comments', comments);
  }
  const map = new Y.Map<unknown>();
  comments.set(id, map);
  map.set('anchor', { x: 1, y: 2 });
  map.set('createdAt', 1_000);
  map.set('resolved', resolved);
  map.set('resolvedBy', resolved ? { id: 'bob', name: 'Bob' } : null);
  const replies = new Y.Array<Y.Map<unknown>>();
  map.set('replies', replies);
  for (const [mid, authorId, text] of messages) addMessage(replies, mid, authorId, text);
}

function addMessage(replies: Y.Array<Y.Map<unknown>>, id: string, authorId: string, text: string) {
  const message = new Y.Map<unknown>();
  message.set('id', id);
  message.set('authorId', authorId);
  message.set('authorName', authorId);
  message.set('text', text);
  message.set('createdAt', 2_000);
  replies.push([message]);
}

const comments = (doc: Y.Doc) => doc.getMap('session').get('comments') as Y.Map<Y.Map<unknown>>;
const replies = (doc: Y.Doc, id: string) =>
  comments(doc).get(id)!.get('replies') as Y.Array<Y.Map<unknown>>;

describe('diffComments', () => {
  const now = Date.parse('2026-05-06T07:08:09Z');

  it('has nothing to say about a board without comments or without changes', () => {
    const doc = new Y.Doc();
    expect(diffComments(summarizeComments(doc), summarizeComments(doc), now)).toEqual([]);
    thread(doc, 't', [['m1', 'alice', 'hello']]);
    expect(diffComments(summarizeComments(doc), summarizeComments(doc), now)).toEqual([]);
  });

  it('reports a new thread and a reply as comment.created, dated as the message, without the text', () => {
    const doc = new Y.Doc();
    const before = summarizeComments(doc);
    thread(doc, 't', [['m1', 'alice', 'secret text']]);
    addMessage(replies(doc, 't'), 'm2', 'bob', 'another secret');

    const events = diffComments(before, summarizeComments(doc), now);

    expect(events).toEqual([
      {
        type: 'comment.created',
        threadId: 't',
        commentId: 'm1',
        authorId: 'alice',
        at: '1970-01-01T00:00:02.000Z',
      },
      {
        type: 'comment.created',
        threadId: 't',
        commentId: 'm2',
        authorId: 'bob',
        at: '1970-01-01T00:00:02.000Z',
      },
    ]);
    expect(JSON.stringify(events)).not.toContain('secret');
  });

  it('reports a message whose text changed as comment.updated', () => {
    const doc = new Y.Doc();
    thread(doc, 't', [['m1', 'alice', 'one']]);
    const before = summarizeComments(doc);
    replies(doc, 't').get(0).set('text', 'two');

    expect(diffComments(before, summarizeComments(doc), now)).toEqual([
      {
        type: 'comment.updated',
        threadId: 't',
        commentId: 'm1',
        authorId: 'alice',
        at: new Date(now).toISOString(),
      },
    ]);
  });

  it('reports a deleted reply and a deleted thread as comment.deleted', () => {
    const doc = new Y.Doc();
    thread(doc, 't', [
      ['m1', 'alice', 'one'],
      ['m2', 'bob', 'two'],
    ]);
    thread(doc, 'u', [['m3', 'carol', 'three']]);
    const before = summarizeComments(doc);
    replies(doc, 't').delete(1, 1);
    comments(doc).delete('u');

    const events = diffComments(before, summarizeComments(doc), now);

    expect(events.map((e) => [e.type, e.commentId, e.authorId])).toEqual([
      ['comment.deleted', 'm2', 'bob'],
      ['comment.deleted', 'm3', 'carol'],
    ]);
  });

  it('reports a thread that turned resolved, by who resolved it, and nothing for opening it again', () => {
    const doc = new Y.Doc();
    thread(doc, 't', [['m1', 'alice', 'one']]);
    const open = summarizeComments(doc);
    const map = comments(doc).get('t')!;
    map.set('resolved', true);
    map.set('resolvedBy', { id: 'bob', name: 'Bob' });
    const resolved = summarizeComments(doc);

    expect(diffComments(open, resolved, now)).toEqual([
      {
        type: 'comment.resolved',
        threadId: 't',
        commentId: 'm1',
        authorId: 'bob',
        at: new Date(now).toISOString(),
      },
    ]);
    map.set('resolved', false);
    expect(diffComments(resolved, summarizeComments(doc), now)).toEqual([]);
  });

  it('skips what is not a thread', () => {
    const doc = new Y.Doc();
    comments(doc); // undefined: no comments yet
    doc.getMap('session').set('comments', 'garbage');
    expect(summarizeComments(doc).size).toBe(0);
  });

  it('skips messages the backend would refuse and dates a bad time as now', () => {
    const doc = new Y.Doc();
    thread(doc, 't', [
      ['ok', 'alice', 'hi'],
      ['', 'alice', 'no id'],
      ['long', 'a'.repeat(257), 'long author'],
      ['blank', '  ', 'blank author'],
    ]);
    thread(doc, 'x'.repeat(129), [['m', 'alice', 'long thread id']]);
    replies(doc, 't').get(0).set('createdAt', 1e20);

    const events = diffComments(new Map(), summarizeComments(doc), Date.UTC(2026, 0, 1));

    expect(events).toEqual([
      expect.objectContaining({ commentId: 'ok', at: '2026-01-01T00:00:00.000Z' }),
    ]);
  });

  it.each([1e15, -1e14, 253_402_300_800_000, -62_135_596_800_001])(
    'dates the time %s, outside years 1 to 9999, as now',
    (createdAt) => {
      const doc = new Y.Doc();
      thread(doc, 't', [['ok', 'alice', 'hi']]);
      replies(doc, 't').get(0).set('createdAt', createdAt);

      const events = diffComments(new Map(), summarizeComments(doc), Date.UTC(2026, 0, 1));

      expect(events).toEqual([expect.objectContaining({ at: '2026-01-01T00:00:00.000Z' })]);
    },
  );
});
