import * as Y from 'yjs';
import { SESSION_MAP_KEY } from './viewer-writes.js';

/** Where the canvas keeps the comments, inside the `session` map (apps/frontend-canvas/src/comments/comments.ts, #733). */
const COMMENTS_KEY = 'comments';

export type CommentEventType =
  | 'comment.created'
  | 'comment.updated'
  | 'comment.deleted'
  | 'comment.resolved';

/** What a webhook says about a comment (#963): who, which, when, never the text. */
export interface CommentEvent {
  type: CommentEventType;
  threadId: string;
  commentId: string;
  authorId: string;
  /** ISO 8601 time. */
  at: string;
}

interface MessageSummary {
  authorId: string;
  text: string;
  createdAt: number;
}

interface ThreadSummary {
  resolved: boolean;
  resolvedBy: string | null;
  /** In the order they were written, the first one is the comment itself. */
  messages: ReadonlyMap<string, MessageSummary>;
}

/** The comments of a board as plain data, to compare one save with the next. */
export type CommentsSummary = ReadonlyMap<string, ThreadSummary>;

/** The limits of the backend's `BoardCommentEventEndpoints.IsValid`: an event beyond them would be refused for the whole batch. */
export const MAX_EVENTS_PER_REPORT = 500;
const validId = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max;
const MIN_TIME = -62_135_596_800_000; // 0001-01-01T00:00:00Z
const MAX_TIME = 253_402_300_799_999; // 9999-12-31T23:59:59.999Z
/** A time the backend's DateTimeOffset holds (years 1 to 9999); anything else counts as undated (0), which `diffComments` replaces with now. */
const validTime = (value: unknown): number =>
  typeof value === 'number' && value >= MIN_TIME && value <= MAX_TIME ? value : 0;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads the threads of a document, skipping what another client wrote in a shape this does not know. */
export function summarizeComments(doc: Y.Doc): CommentsSummary {
  const summary = new Map<string, ThreadSummary>();
  const comments = doc.getMap<unknown>(SESSION_MAP_KEY).get(COMMENTS_KEY);
  if (!(comments instanceof Y.Map)) return summary;
  comments.forEach((thread, threadId) => {
    if (!validId(threadId, 128)) return;
    const raw: unknown = thread instanceof Y.Map ? thread.toJSON() : null;
    if (!isObject(raw) || !Array.isArray(raw['replies'])) return;
    const messages = new Map<string, MessageSummary>();
    for (const reply of raw['replies'] as unknown[]) {
      if (
        isObject(reply) &&
        validId(reply['id'], 128) &&
        validId(reply['authorId'], 256) &&
        typeof reply['text'] === 'string'
      ) {
        messages.set(reply['id'], {
          authorId: reply['authorId'],
          text: reply['text'],
          createdAt: validTime(reply['createdAt']),
        });
      }
    }
    if (messages.size === 0) return;
    const by = raw['resolvedBy'];
    summary.set(threadId, {
      resolved: raw['resolved'] === true,
      resolvedBy: isObject(by) && validId(by['id'], 256) ? by['id'] : null,
      messages,
    });
  });
  return summary;
}

/**
 * What changed between two saves: a message that is new is `comment.created`, one whose text differs `comment.updated`, one that
 * is gone (alone or with its thread) `comment.deleted`, and a thread that turned resolved `comment.resolved` (opening it again
 * sends nothing). `now` stands for changes the document does not date.
 */
export function diffComments(
  previous: CommentsSummary,
  current: CommentsSummary,
  now: number,
): CommentEvent[] {
  const events: CommentEvent[] = [];
  const event = (
    type: CommentEventType,
    threadId: string,
    commentId: string,
    authorId: string,
    at: number,
  ): void => {
    events.push({ type, threadId, commentId, authorId, at: new Date(at || now).toISOString() });
  };

  for (const [threadId, thread] of current) {
    const before = previous.get(threadId);
    for (const [id, message] of thread.messages) {
      const was = before?.messages.get(id);
      if (!was) event('comment.created', threadId, id, message.authorId, message.createdAt);
      else if (was.text !== message.text)
        event('comment.updated', threadId, id, message.authorId, now);
    }
    for (const [id, message] of before?.messages ?? []) {
      if (!thread.messages.has(id)) event('comment.deleted', threadId, id, message.authorId, now);
    }
    if (thread.resolved && !before?.resolved) {
      const [first] = thread.messages;
      event('comment.resolved', threadId, first[0], thread.resolvedBy ?? first[1].authorId, now);
    }
  }
  for (const [threadId, thread] of previous) {
    if (current.has(threadId)) continue;
    for (const [id, message] of thread.messages)
      event('comment.deleted', threadId, id, message.authorId, now);
  }
  return events;
}
