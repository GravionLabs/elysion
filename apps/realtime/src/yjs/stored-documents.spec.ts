/**
 * The documents stored by earlier releases load in this service (#1226). The canvas keeps them and says how one is added:
 * apps/frontend-canvas/src/yjs/stored-documents.spec.ts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { InMemoryDocumentStore } from '../persistence/in-memory-document-store.js';
import type { PresenceRelay } from '../presence/presence-relay.js';
import { inertDocumentRelay } from '../testing/fake-document-relay.js';
import { summarizeComments } from './comment-diff.js';
import { rebuildDocument } from './compaction.js';
import { fileReferences, listedFiles } from './file-references.js';
import { readGeneration } from './generation.js';
import { YjsRoomRegistry } from './yjs-room-registry.js';

const DIRECTORY = fileURLToPath(
  new URL('../../../frontend-canvas/src/fixtures/stored-documents/', import.meta.url),
);

// oxlint-disable-next-line typescript/no-explicit-any -- parsed JSON of a stored file
type Json = any;
type Content = Record<string, Record<string, Json>>;

const documents = readdirSync(DIRECTORY)
  .filter((file) => /^\d{3}\.yjs$/.test(file))
  .map((file) => file.slice(0, 3));

const contentOf = (doc: Y.Doc): Content =>
  Object.fromEntries([...doc.share.keys()].map((name) => [name, doc.getMap(name).toJSON()]));

it('finds the stored documents', () => {
  expect(documents).toContain('001');
});

describe.each(documents)('stored document %s', (name) => {
  const content: Content = JSON.parse(readFileSync(`${DIRECTORY}${name}.json`, 'utf8')).content;
  let registry: YjsRoomRegistry;
  let doc: Y.Doc;

  beforeEach(async () => {
    const store = new InMemoryDocumentStore();
    await store.save('board', readFileSync(`${DIRECTORY}${name}.yjs`), null);
    const presence = {
      subscribe: vi.fn().mockResolvedValue(undefined),
      unsubscribe: vi.fn().mockResolvedValue(undefined),
      snapshot: vi.fn().mockResolvedValue([]),
    } as unknown as PresenceRelay;
    registry = new YjsRoomRegistry(presence, store, inertDocumentRelay());
    doc = (await registry.getOrLoad('board')).doc;
  });

  afterEach(async () => {
    await registry.onModuleDestroy();
  });

  it('loads with the content of every root map', () => {
    expect(contentOf(doc)).toEqual(content);
  });

  it('has the files, the comments and the generation', () => {
    const files = Object.keys(content['files']).sort();
    expect(listedFiles(doc)).toEqual(files);
    expect(fileReferences(doc)).toEqual(files);
    expect(readGeneration(doc)).toBe(content['meta']['generation']);

    const comments = Object.entries<Json>(content['session']['comments']);
    const summary = summarizeComments(doc);
    expect(summary.size).toBe(comments.length);
    for (const [threadId, thread] of comments) {
      expect(summary.get(threadId)).toEqual({
        resolved: thread.resolved,
        resolvedBy: thread.resolvedBy?.id ?? null,
        messages: new Map(
          thread.replies.map((reply: Json) => [
            reply.id,
            { authorId: reply.authorId, text: reply.text, createdAt: reply.createdAt },
          ]),
        ),
      });
    }
  });

  it('keeps all content when compaction looks at it', () => {
    const before = Y.encodeStateAsUpdate(doc);

    // `null`: the document holds shared types (the comments), which compaction does not copy; the document stays.
    const rebuilt = new Y.Doc();
    Y.applyUpdate(rebuilt, rebuildDocument(doc) ?? before);

    const { meta, ...others } = contentOf(rebuilt);
    const { meta: storedMeta, ...storedOthers } = content;
    expect(others).toEqual(storedOthers);
    expect(meta).toEqual({ ...storedMeta, generation: readGeneration(rebuilt) });
  });

  it('copies every root map when rebuildDocument rebuilds it without its shared types', () => {
    const session = doc.getMap('session');
    const shared = [...session.entries()].filter(([, value]) => value instanceof Y.AbstractType);
    for (const [key] of shared) session.delete(key);

    const state = rebuildDocument(doc);

    expect(state).not.toBeNull();
    const rebuilt = new Y.Doc();
    Y.applyUpdate(rebuilt, state!);
    const expectedSession = { ...content['session'] };
    for (const [key] of shared) delete expectedSession[key];
    expect(contentOf(rebuilt)).toEqual({
      ...content,
      meta: { ...content['meta'], generation: readGeneration(rebuilt) },
      session: expectedSession,
    });
    expect(readGeneration(rebuilt)).not.toBe(content['meta']['generation']);
  });
});
