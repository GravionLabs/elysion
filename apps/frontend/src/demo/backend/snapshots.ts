import type { BoardSnapshotInfo } from '../../app/board/canvas-element';
import type { DemoBoard, DemoData } from '../store/demo-data';
import type { FileChange } from '../store/demo-store';
import { copyImages } from './board-content';
import type { DemoResponse, Route, RouteCall } from './http';
import { badRequest, created, noContent, notFound, ok, refused } from './http';
import { addFilledBoard, nameWithLabel, newBoard } from './new-board';
import { newId } from './new-id';
import { DEMO_PERSON } from './person';
import { shown } from './shown-board';
import { snapshotKey } from './snapshot-files';
import { withBoard } from './with-board';

/** The rules of the business backend (ADR 0032: `BoardSnapshot`, `BoardSnapshotService`, `BoardSnapshotEndpoints`). */
const MAX_NAME_LENGTH = 120;
const MAX_SAVED = 100;
const MAX_BEFORE_RESTORE = 50;
const MAX_LABEL_LENGTH = 60;
const BEFORE_RESTORE = 'Before restore';

/** A name as it is stored (`null` when nothing is left of it), or `undefined` when it is refused. */
function nameOf(body: unknown): string | null | undefined {
  const sent = (body as { name?: unknown } | null | undefined)?.name ?? '';
  if (typeof sent !== 'string') return undefined;
  const name = sent.trim();
  return name.length <= MAX_NAME_LENGTH ? name || null : undefined;
}

const invalidName = () => badRequest(`The name must be 1 to ${MAX_NAME_LENGTH} characters.`);

/** What a board made from a version is called after: the name of the version, or when it was made. */
function labelOf({ name, createdAt }: BoardSnapshotInfo): string {
  const label = name ?? `${createdAt.slice(0, 16).replace('T', ' ')} UTC`;
  return label.slice(0, MAX_LABEL_LENGTH).trimEnd();
}

/** Adds a version to the board, as the newest one. */
function keep(
  boardId: string,
  document: Uint8Array,
  made: Pick<BoardSnapshotInfo, 'kind' | 'name' | 'author'>,
  now: Date,
  data: DemoData,
  files: FileChange[],
): BoardSnapshotInfo {
  const snapshot: BoardSnapshotInfo = {
    id: newId(),
    ...made,
    createdAt: now.toISOString(),
    sizeBytes: document.byteLength,
    elementCount: null,
  };
  (data.snapshots[boardId] ??= []).unshift(snapshot);
  files.push({
    kind: 'put',
    key: snapshotKey(boardId, snapshot.id),
    file: { type: 'application/octet-stream', bytes: new Uint8Array(document).buffer },
  });
  return snapshot;
}

/** Drops the oldest "Before restore" versions beyond the limit. */
function dropSurplus(boardId: string, data: DemoData, files: FileChange[]): void {
  const all = data.snapshots[boardId] ?? [];
  const surplus = all.filter(({ kind }) => kind !== 'Manual').slice(MAX_BEFORE_RESTORE);
  for (const { id } of surplus) files.push({ kind: 'remove', key: snapshotKey(boardId, id) });
  data.snapshots[boardId] = all.filter((snapshot) => !surplus.includes(snapshot));
}

/** Answers with what `work` makes of the version in the address. */
const withSnapshot = (
  call: RouteCall,
  mode: 'read' | 'write',
  work: (
    snapshot: BoardSnapshotInfo,
    board: DemoBoard,
    data: DemoData,
    files: FileChange[],
  ) => DemoResponse,
) =>
  withBoard(call, mode, (board, data, files) => {
    const id = call.params['snapshotId'];
    const snapshot = data.snapshots[board.id]?.find((candidate) => candidate.id === id);
    return snapshot ? work(snapshot, board, data, files) : notFound();
  });

interface StoredVersion {
  board: DemoBoard;
  snapshot: BoardSnapshotInfo;
  document: ArrayBuffer;
}

/** Answers with what `work` makes of the version in the address and its document. */
async function withDocument(
  call: RouteCall,
  work: (version: StoredVersion) => DemoResponse | Promise<DemoResponse>,
): Promise<DemoResponse> {
  const found = await withSnapshot(call, 'read', (snapshot, board) => ok({ snapshot, board }));
  if (found.status !== 200) return found;
  const { snapshot, board } = found.body as Omit<StoredVersion, 'document'>;
  const file = await call.store.file(snapshotKey(board.id, snapshot.id));
  return file
    ? work({ board, snapshot, document: file.bytes })
    : refused(410, 'The stored version is missing.');
}

async function create(call: RouteCall): Promise<DemoResponse> {
  const name = nameOf(call.body);
  const document = await call.documents.read(call.params['id'].toLowerCase());
  return withBoard(call, 'write', ({ id }, data, files) => {
    if (name === undefined) return invalidName();
    const saved = (data.snapshots[id] ?? []).filter(({ kind }) => kind === 'Manual');
    if (saved.length >= MAX_SAVED) {
      return refused(409, `A board keeps at most ${MAX_SAVED} saved versions.`);
    }
    if (!document) return refused(409, 'The board has nothing saved yet.');
    const made = { kind: 'Manual', name, author: DEMO_PERSON.name } as const;
    return created(keep(id, document, made, call.now, data, files));
  });
}

/** Keeps the board as it is as "Before restore", and only when that is stored puts the content of the version on it. */
const restore = (call: RouteCall) =>
  withDocument(call, async ({ board, document }) => {
    const current = await call.documents.read(board.id);
    const answer = await withBoard(call, 'write', ({ id }, data, files) => {
      if (!current) return ok({ before: null });
      const made = { kind: 'BeforeRestore', name: BEFORE_RESTORE, author: null } as const;
      const before = keep(id, current, made, call.now, data, files);
      dropSurplus(id, data, files);
      return ok({ before });
    });
    if (answer.status === 200) await call.documents.restore(board.id, new Uint8Array(document));
    return answer;
  });

/** "Open as new board": with the images of the board, but without its picture, which shows what is on it now. */
const openAsNewBoard = (call: RouteCall) =>
  withDocument(call, ({ board, snapshot, document }) => {
    const name = nameWithLabel(shown(board, call.language).name, labelOf(snapshot));
    const copy = newBoard(name, call.now);
    return addFilledBoard(
      call,
      copy,
      () => call.documents.write(copy.id, new Uint8Array(document)),
      (source, data, files) => copyImages(source.id, copy.id, data, files),
    );
  });

export const snapshotRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/boards/:id/snapshots',
    answer: (call) => withBoard(call, 'read', ({ id }, data) => ok(data.snapshots[id] ?? [])),
  },
  { method: 'POST', path: '/api/boards/:id/snapshots', answer: create },
  {
    method: 'PATCH',
    path: '/api/boards/:id/snapshots/:snapshotId',
    answer: (call) =>
      withSnapshot(call, 'write', (snapshot) => {
        const name = nameOf(call.body);
        if (!name) return invalidName();
        if (snapshot.kind !== 'Manual') {
          return refused(409, 'Only a saved version can be renamed.');
        }
        snapshot.name = name;
        return ok(snapshot);
      }),
  },
  {
    method: 'DELETE',
    path: '/api/boards/:id/snapshots/:snapshotId',
    answer: (call) =>
      withSnapshot(call, 'write', (snapshot, { id }, data, files) => {
        data.snapshots[id] = data.snapshots[id].filter((kept) => kept !== snapshot);
        files.push({ kind: 'remove', key: snapshotKey(id, snapshot.id) });
        return noContent();
      }),
  },
  {
    method: 'GET',
    path: '/api/boards/:id/snapshots/:snapshotId/document',
    answer: (call) => withDocument(call, ({ document }) => ok(document)),
  },
  {
    method: 'POST',
    path: '/api/boards/:id/snapshots/:snapshotId/restore',
    answer: restore,
  },
  {
    method: 'POST',
    path: '/api/boards/:id/snapshots/:snapshotId/copy',
    answer: openAsNewBoard,
  },
];
