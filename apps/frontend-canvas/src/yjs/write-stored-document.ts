/**
 * The board of the stored documents (#1226): a `Y.Doc` with everything the canvas writes, built from fixed input by the functions
 * the canvas writes with, so that the same code gives the same content. `stored-documents.spec.ts` compares it with the newest
 * document in `fixtures/stored-documents/` and writes the files; this module does no I/O. Only tests import it.
 */
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import * as Y from 'yjs';
import { writeGrid } from '../board-settings';
import { addReply, addThread, ensureComments, setResolved } from '../comments/comments';
import { addItem, changeAgenda, linkFrame, startItem } from '../facilitation/agenda';
import { startPresenting, summonEveryone } from '../facilitation/presenter';
import { startTimer } from '../facilitation/timer';
import elements from '../fixtures/stored-documents/elements.json';
import { ExcalidrawYjsBinding } from './excalidraw-binding';

const NOW = Date.UTC(2026, 0, 1, 12);
const ADA = { id: 'user-ada', name: 'Ada' };
const GRACE = { id: 'user-grace', name: 'Grace' };

/** What a stored document holds, as plain JSON. */
export interface DocumentContent {
  /** The entries of every root map of the document. */
  content: Record<string, Record<string, unknown>>;
  /** Where the content holds a shared Yjs type and not a plain value, which `content` alone does not show. */
  sharedTypes: string[];
}

export function buildStoredBoard(): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = 1;
  let ids = 0;
  // Kept to put it back; bound, so that it still works as `crypto.randomUUID()`.
  const randomUUID = crypto.randomUUID.bind(crypto);
  crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`;
  try {
    const binding = new ExcalidrawYjsBinding(doc);
    binding.onLocalChange(elements as unknown as OrderedExcalidrawElement[]);
    binding.destroy();
    // The binding writes a file reference only after an upload: set here as it does (`yjs/files.ts`).
    doc.getMap('files').set('file-logo-0001', { mimeType: 'image/png', created: NOW });

    writeGrid(doc, { show: true, snap: false, size: 40, guides: false });
    // The realtime service's `generation.ts`.
    doc.getMap('meta').set('generation', '00000000-0000-4000-9000-000000000001');

    startTimer(doc, 5 * 60_000, ADA, NOW);
    changeAgenda(doc, (items) => {
      const planned = addItem(addItem(items, 'agenda-1', 'Collect', 5), 'agenda-2', 'Decide', 15);
      return startItem(linkFrame(planned, 'agenda-1', 'frame-1'), 'agenda-1', NOW);
    });

    ensureComments(doc);
    const open = addThread(doc, { elementId: 'sticky-1' }, 'Can we ship this?', ADA, NOW);
    addReply(doc, open, `Yes, @{${ADA.id}}.`, GRACE, NOW + 60_000, { [ADA.id]: ADA.name });
    const done = addThread(doc, { x: 420, y: 260 }, 'Remove the circle.', GRACE, NOW + 120_000);
    setResolved(doc, done, true, ADA);

    startPresenting(doc, ADA.id, NOW);
    summonEveryone(doc, ADA.id, { x: 0, y: 0, width: 1280, height: 720 }, NOW, 'summon-1');
    addLegacyVoting(doc);
    return doc;
  } finally {
    crypto.randomUUID = randomUUID;
  }
}

/** An open voting as written before ADR 0029, in the nested types that `facilitation/voting-legacy.ts` reads. */
function addLegacyVoting(doc: Y.Doc): void {
  const voting = new Y.Map<unknown>();
  doc.getMap('session').set('voting', voting);
  const sessions = new Y.Map<unknown>();
  voting.set('sessions', sessions);
  const session = new Y.Map<unknown>();
  sessions.set('voting-1', session);
  session.set('name', 'What first?');
  session.set('status', 'open');
  const votes = new Y.Map<unknown>();
  session.set('votes', votes);
  for (const [user, picks] of [
    [ADA.id, ['sticky-1', 'rect-1']],
    [GRACE.id, ['sticky-1', 'deleted-1']],
  ] as const) {
    const list = new Y.Array<string>();
    list.push([...picks]);
    votes.set(user, list);
  }
  voting.set('openSessionId', 'voting-1');
}

export function contentOf(doc: Y.Doc): DocumentContent {
  const sharedTypes: string[] = [];
  const visit = (value: unknown, path: string): void => {
    if (value instanceof Y.Map) {
      sharedTypes.push(`${path}: Y.Map`);
      for (const [key, child] of value.entries()) visit(child, `${path}.${key}`);
    } else if (value instanceof Y.Array) {
      sharedTypes.push(`${path}: Y.Array`);
      value.toArray().forEach((child, index) => visit(child, `${path}.${index}`));
    } else if (value instanceof Y.AbstractType) {
      sharedTypes.push(`${path}: ${value.constructor.name}`);
    }
  };
  const content: DocumentContent['content'] = {};
  // Every root of the canvas and the realtime service is a map.
  for (const name of [...doc.share.keys()].sort()) {
    const root = doc.getMap<unknown>(name);
    for (const [key, value] of root.entries()) visit(value, `${name}.${key}`);
    content[name] = root.toJSON();
  }
  // Through JSON: what the stored file holds (no `undefined`).
  return JSON.parse(JSON.stringify({ content, sharedTypes: sharedTypes.sort() }));
}
