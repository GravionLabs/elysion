import type { BoardInfo } from '../../app/board/board-api';
import type { DemoData } from '../store/demo-data';
import type { FileChange, StoredFile } from '../store/demo-store';
import { boardFull, checkImage, checkPicture, isImageId, MAX_IMAGES_PER_BOARD } from './file-rules';
import type { DemoResponse, Route, RouteCall } from './http';
import { noContent, notFound, ok } from './http';
import { builtInTemplate, templateContent } from './templates';
import { withBoard } from './with-board';

const imageKey = (boardId: string, fileId: string) => `images/${boardId}/${fileId}`;
const pictureKey = (boardId: string) => `pictures/${boardId}`;

const TOKEN_LIFETIME_MS = 60_000;

/** Gives a board the images of another one. */
export function copyImages(
  fromId: string,
  toId: string,
  data: DemoData,
  files: FileChange[],
): void {
  const images = data.images[fromId];
  if (!images) return;
  data.images[toId] = [...images];
  for (const id of images) {
    files.push({ kind: 'copy', key: imageKey(fromId, id), to: imageKey(toId, id) });
  }
}

/** Gives the copy of a board the images and the picture of its source. */
export function copyFiles(
  from: BoardInfo,
  to: BoardInfo,
  data: DemoData,
  files: FileChange[],
  now: Date,
): void {
  copyImages(from.id, to.id, data, files);
  if (from.hasThumbnail) {
    files.push({ kind: 'copy', key: pictureKey(from.id), to: pictureKey(to.id) });
    to.hasThumbnail = true;
    to.thumbnailUpdatedAt = now.toISOString();
  }
}

/** Removes the images and the picture of a board. */
export function removeFiles(boardId: string, data: DemoData, files: FileChange[]): void {
  for (const id of data.images[boardId] ?? []) {
    files.push({ kind: 'remove', key: imageKey(boardId, id) });
  }
  delete data.images[boardId];
  files.push({ kind: 'remove', key: pictureKey(boardId) });
}

/**
 * The template the board still waits for, or `null`. A demo stored before a built-in template was removed (#1422) can name
 * one that is gone: such a board is blank.
 */
const starterOf = ({ starterTemplateId }: BoardInfo): string | null =>
  builtInTemplate(starterTemplateId ?? undefined)?.id ?? null;

/** The board as the list shows it: one that still waits for its template has the picture of the template. */
export function withPicture(board: BoardInfo): BoardInfo {
  const starterTemplateId = starterOf(board);
  return starterTemplateId && !board.hasThumbnail
    ? { ...board, starterTemplateId, hasThumbnail: true, thumbnailUpdatedAt: board.createdAt }
    : { ...board, starterTemplateId };
}

const asBlob = ({ type, bytes }: StoredFile) => new Blob([bytes], { type });

async function fileAnswer({ store }: RouteCall, key: string): Promise<DemoResponse> {
  const file = await store.file(key);
  return file ? ok(asBlob(file)) : notFound();
}

async function templatePicture(call: RouteCall, templateId: string): Promise<DemoResponse> {
  const template = await templateContent(templateId, call.language, call.scenes);
  const picture = template && (await call.drawScene(template.scene));
  return picture ? ok(picture) : notFound();
}

export const boardContentRoutes: Route[] = [
  {
    // Answered and taken off in one transaction, so that of two tabs only one puts it on the board.
    method: 'DELETE',
    path: '/api/boards/:id/starter-template',
    answer: (call) =>
      withBoard(call, 'write', (board) => {
        const templateId = starterOf(board);
        if (!templateId) return noContent();
        board.starterTemplateId = null;
        return ok({ templateId });
      }),
  },
  {
    method: 'PUT',
    path: '/api/boards/:id/files/:fileId',
    answer: async (call) => {
      const { fileId } = call.params;
      const checked = await checkImage(fileId, call.body);
      return withBoard(call, 'write', ({ id }, data, files) => {
        if ('refusal' in checked) return checked.refusal;
        const images = (data.images[id] ??= []);
        // Never replaced: the id is a hash of the content, so the same image again is there already.
        if (images.includes(fileId)) return noContent();
        if (images.length >= MAX_IMAGES_PER_BOARD) return boardFull();
        images.push(fileId);
        files.push({ kind: 'put', key: imageKey(id, fileId), file: checked.file });
        return noContent();
      });
    },
  },
  {
    method: 'GET',
    path: '/api/boards/:id/files/:fileId',
    answer: (call) => {
      const { id, fileId } = call.params;
      return isImageId(fileId) ? fileAnswer(call, imageKey(id.toLowerCase(), fileId)) : notFound();
    },
  },
  {
    method: 'PUT',
    path: '/api/boards/:id/thumbnail',
    answer: async (call) => {
      const checked = await checkPicture(call.body);
      return withBoard(call, 'write', (board, _, files) => {
        if ('refusal' in checked) return checked.refusal;
        files.push({ kind: 'put', key: pictureKey(board.id), file: checked.file });
        board.hasThumbnail = true;
        board.thumbnailUpdatedAt = call.now.toISOString();
        return noContent();
      });
    },
  },
  {
    method: 'GET',
    path: '/api/boards/:id/thumbnail',
    answer: async (call) => {
      const found = await withBoard(call, 'read', (board) => ok(board));
      if (found.status !== 200) return found;
      const board = found.body as BoardInfo;
      if (board.hasThumbnail) return fileAnswer(call, pictureKey(board.id));
      const starterTemplateId = starterOf(board);
      return starterTemplateId ? templatePicture(call, starterTemplateId) : notFound();
    },
  },
  {
    // `LocalBoardSocket` asks for no token; the canvas and the clock of the timer want an answer.
    method: 'POST',
    path: '/api/realtime/token',
    answer: ({ now }) =>
      ok({
        token: 'demo',
        expiresAt: new Date(now.getTime() + TOKEN_LIFETIME_MS).toISOString(),
        serverTime: now.getTime(),
      }),
  },
];
