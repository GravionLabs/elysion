import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  PreconditionFailedException,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBody, ApiExtraModels, ApiHeader, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AccessToken } from '../auth/access-token.decorator.js';
import { PublicApi } from '../auth/public-api.js';
import { type Board, BusinessBackendClient } from '../boards/business-backend.client.js';
import { isUuid, uuidPipe as uuid } from '../boards/request-parsing.js';
import {
  BoardName,
  BoardPage,
  EXAMPLE_IDS,
  ElementsBody,
  ElementsWritten,
  NewBoard,
  PublicBoard,
  Scene,
  SceneFile,
} from './dto.js';
import { languageOf } from './language.js';
import { type Page, paginate, timeKey } from './pagination.js';
import { PublicRoute } from './public-route.js';
import { type Scene as SceneShape, emptyScene, sceneOf } from './scene.js';

export const PUBLIC_PREFIX = '/public/v1';

const BOARD_EXAMPLE = {
  id: EXAMPLE_IDS.BOARD_ID,
  name: 'Sprint 42 retro',
  createdAt: '2026-10-31T09:15:00Z',
  roomId: null,
};

/** The fields of a board the public API shows: not the caller's own state (favorite, last opened) or the preview picture. */
export function toPublicBoard(board: Board): PublicBoard {
  return {
    id: board.id,
    name: board.name,
    createdAt: board.createdAt,
    roomId: board.roomId ?? null,
  };
}

/** The `ETag` of a board: changes when its name or room does. Quoted, strong. */
export function boardEtag(board: Board): string {
  const hash = createHash('sha256')
    .update(JSON.stringify([board.id, board.name, board.roomId ?? null]))
    .digest('base64url');
  return `"${hash.slice(0, 27)}"`;
}

/** Whether an `If-Match` header names this `ETag` (one of a list, `*` for any; a weak one never matches, RFC 9110). */
export function ifMatchAccepts(header: string, etag: string): boolean {
  return header
    .split(',')
    .map((value) => value.trim())
    .some((value) => value === '*' || value === etag);
}

const CHANGED_MESSAGE = 'The board changed since it was read: read it again.';

/** The name in a JSON body; its rules (1 to 120 characters) are the business backend's, which answers 400. */
function nameFrom(body: unknown): string {
  const name = (body as { name?: unknown } | null)?.name;
  if (typeof name !== 'string') {
    throw new BadRequestException('A board needs a name, as text.');
  }
  return name;
}

/** An optional id in a JSON body, `null` like none; whether it names something is the backend's to say. */
function optionalId(body: unknown, field: 'templateId' | 'roomId'): string | undefined {
  const id = (body as Record<string, unknown>)[field] ?? undefined;
  if (id !== undefined && (typeof id !== 'string' || !isUuid(id))) {
    throw new BadRequestException(`${field} is not an id.`);
  }
  return id;
}

/** The elements of a JSON body: a scene or `{ elements }`; each element is checked by the realtime service, which writes them. */
function elementsFrom(body: unknown): unknown[] {
  const elements = (body as { elements?: unknown } | null)?.elements;
  if (!Array.isArray(elements)) {
    throw new BadRequestException('The body needs elements, a list of Excalidraw elements.');
  }
  return elements;
}

const ELEMENTS_EXAMPLE = {
  elements: [
    { id: 'k3Jd9', type: 'rectangle', x: 120, y: 80, width: 200, height: 120 },
    { id: 'Tq7mZ', type: 'text', x: 140, y: 100, text: 'Keep doing' },
  ],
};

/** The errors of a write of elements: a malformed element, a body over 1 MiB, a write over a limit of the board, the realtime service down. */
const ELEMENTS_WRITE_ERRORS = [400, 404, 413, 422, 503];

/** A file id as Excalidraw makes them (a hash or a nanoid); anything else cannot exist and never reaches the backend. */
const FILE_ID = /^[A-Za-z0-9_-]{1,128}$/;

const boardsOrder = {
  key: (board: PublicBoard) => [timeKey(board.createdAt), board.id],
  directions: ['desc', 'asc'] as Array<'asc' | 'desc'>,
};

/**
 * Boards on the public API (ADR 0033, #852): list, read, create, rename (with `ETag` and `If-Match`), delete, duplicate, the
 * elements of a board (read, and written through the realtime service, #961) and its files (read-only). Every call is passed on
 * to the business backend with the caller's own token, which decides as for the browser: a token acts as its owner and never
 * sees more.
 */
@PublicApi()
@ApiTags('Boards')
@ApiExtraModels(SceneFile)
@Controller('public/v1/boards')
export class PublicBoardsController {
  constructor(private readonly backend: BusinessBackendClient) {}

  @Get()
  @PublicRoute({
    scope: 'boards:read',
    summary: 'List boards',
    description:
      'The boards the caller is a member of (directly, through a room or a group), newest first, a page at a time.',
    status: 200,
    type: BoardPage,
    example: { items: [BOARD_EXAMPLE], next: null },
    errors: [400],
  })
  @ApiQuery({
    name: 'roomId',
    required: false,
    description: 'Only the boards of this room.',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiQuery({
    name: 'cursor',
    required: false,
    description: 'The `next` of the page before.',
    schema: { type: 'string' },
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: 'Boards per page, 1 to 200.',
    schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
  })
  async list(
    @AccessToken() token: string,
    @Query('cursor') cursor?: unknown,
    @Query('limit') limit?: unknown,
    @Query('roomId') roomId?: unknown,
  ): Promise<Page<PublicBoard>> {
    if (roomId !== undefined && (typeof roomId !== 'string' || !isUuid(roomId))) {
      throw new BadRequestException('roomId is not an id.');
    }
    const boards = (await this.backend.listBoards(token)).map(toPublicBoard);
    const inRoom =
      roomId === undefined ? boards : boards.filter((board) => board.roomId === roomId);
    return paginate(inRoom, boardsOrder, { cursor, limit });
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @PublicRoute({
    scope: 'boards:write',
    summary: 'Create a board',
    description:
      'A new board owned by the caller: empty, or with `templateId` with the elements and the agenda of a template, and with ' +
      '`roomId` in a room, which needs the role of an editor or owner there. The content is stored before the answer. A ' +
      'template with images, with an element type the API does not write, or over a limit of a board is `422`; when the content ' +
      'cannot be written the answer is `503`. No board is made then. With as many boards as one person may own it is `409`.',
    status: 201,
    type: PublicBoard,
    example: BOARD_EXAMPLE,
    headers: {
      Location: { description: 'The address of the new board.', schema: { type: 'string' } },
      ETag: {
        description: 'The version of the board, for `If-Match`.',
        schema: { type: 'string' },
      },
    },
    errors: [400, 404, 409, 413, 422, 503],
  })
  @ApiBody({
    type: NewBoard,
    examples: {
      board: { value: { name: 'Sprint 42 retro' } },
      fromTemplate: {
        value: {
          name: 'Sprint 42 retro',
          templateId: EXAMPLE_IDS.TEMPLATE_ID,
          language: 'en',
          roomId: EXAMPLE_IDS.ROOM_ID,
        },
      },
    },
  })
  async create(
    @AccessToken() token: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PublicBoard> {
    const name = nameFrom(body);
    const templateId = optionalId(body, 'templateId');
    const roomId = optionalId(body, 'roomId');
    const language = languageOf((body as { language?: unknown }).language);
    return this.created(
      response,
      await this.backend.createBoard(token, name, {
        templateId,
        language: templateId === undefined ? undefined : language,
        roomId,
      }),
    );
  }

  @Get(':id')
  @PublicRoute({
    scope: 'boards:read',
    summary: 'Read a board',
    status: 200,
    type: PublicBoard,
    example: BOARD_EXAMPLE,
    headers: {
      ETag: {
        description: 'The version of the board, for `If-Match`.',
        schema: { type: 'string' },
      },
    },
    errors: [404],
  })
  @ApiParam({ name: 'id', format: 'uuid', example: EXAMPLE_IDS.BOARD_ID })
  async get(
    @AccessToken() token: string,
    @Param('id', uuid) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PublicBoard> {
    const board = await this.backend.getBoard(token, id);
    response.setHeader('ETag', boardEtag(board));
    return toPublicBoard(board);
  }

  @Patch(':id')
  @PublicRoute({
    scope: 'boards:write',
    summary: 'Rename a board',
    description:
      'Editors and owners. Send `If-Match` with the `ETag` of the board as read (or `*` to rename whatever it is called now): ' +
      'a board that was renamed or moved meanwhile is `412`, so a script never overwrites a change it has not seen.',
    status: 200,
    type: PublicBoard,
    example: { ...BOARD_EXAMPLE, name: 'Sprint 42 retro (done)' },
    headers: { ETag: { description: 'The new version of the board.', schema: { type: 'string' } } },
    errors: [400, 404, 412, 413, 428],
  })
  @ApiParam({ name: 'id', format: 'uuid', example: EXAMPLE_IDS.BOARD_ID })
  @ApiHeader({
    name: 'If-Match',
    required: true,
    description: 'The `ETag` of the board, or `*`.',
    example: '"q0dC4Tz0xkS2iY8bS1m2nVq7p3J"',
  })
  @ApiBody({ type: BoardName, examples: { rename: { value: { name: 'Sprint 42 retro (done)' } } } })
  async rename(
    @AccessToken() token: string,
    @Param('id', uuid) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PublicBoard> {
    const name = nameFrom(body);
    if (ifMatch === undefined || ifMatch.trim() === '') {
      throw new HttpException(
        'Send If-Match with the ETag of the board (GET it first), or * to rename it as it is now.',
        HttpStatus.PRECONDITION_REQUIRED,
      );
    }
    const current = await this.backend.getBoard(token, id);
    if (!ifMatchAccepts(ifMatch, boardEtag(current))) {
      throw new HttpException(CHANGED_MESSAGE, HttpStatus.PRECONDITION_FAILED);
    }
    // `*` renames the board as it is. Otherwise the backend checks, where it writes, that the board still is as matched here.
    const expected = ifMatchAccepts(ifMatch, '*')
      ? undefined
      : { name: current.name, roomId: current.roomId ?? null };
    const renamed = await this.backend
      .renameBoard(token, id, name, expected)
      .catch((error: unknown) => {
        if (error instanceof PreconditionFailedException) {
          throw new HttpException(CHANGED_MESSAGE, HttpStatus.PRECONDITION_FAILED);
        }
        throw error;
      });
    response.setHeader('ETag', boardEtag(renamed));
    return toPublicBoard(renamed);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @PublicRoute({
    scope: 'boards:write',
    summary: 'Delete a board',
    description:
      'Owners only. The board, its content, its files and its versions are gone for everybody.',
    status: 204,
    errors: [404],
  })
  @ApiParam({ name: 'id', format: 'uuid', example: EXAMPLE_IDS.BOARD_ID })
  async remove(@AccessToken() token: string, @Param('id', uuid) id: string): Promise<void> {
    await this.backend.deleteBoard(token, id);
  }

  @Post(':id/duplicate')
  @HttpCode(HttpStatus.CREATED)
  @PublicRoute({
    scope: 'boards:write',
    summary: 'Duplicate a board',
    description:
      'A copy of a board the caller may read, owned by the caller, with its content and images (not its members or versions).',
    status: 201,
    type: PublicBoard,
    example: {
      ...BOARD_EXAMPLE,
      id: '0192f7a6-2b3c-7d4e-8f50-617283940a5b',
      name: 'Sprint 42 retro (copy)',
    },
    headers: {
      Location: { description: 'The address of the new board.', schema: { type: 'string' } },
      ETag: { description: 'The version of the new board.', schema: { type: 'string' } },
    },
    errors: [404],
  })
  @ApiParam({ name: 'id', format: 'uuid', example: EXAMPLE_IDS.BOARD_ID })
  async duplicate(
    @AccessToken() token: string,
    @Param('id', uuid) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PublicBoard> {
    return this.created(response, await this.backend.duplicateBoard(token, id));
  }

  @Get(':id/elements')
  @PublicRoute({
    scope: 'boards:read',
    summary: 'Read the elements of a board',
    description:
      'The board as an Excalidraw scene (`.excalidraw`, version 2): the live elements in drawing order, and the images as links to ' +
      'their files (`files.<id>.url`), never inline. It is the state of the last save, at most about 10 seconds behind an open ' +
      'board. Write them with `PUT` (replace) or `PATCH` (change).',
    status: 200,
    type: Scene,
    example: {
      type: 'excalidraw',
      version: 2,
      source: 'elysion',
      elements: [
        {
          id: 'k3Jd9',
          type: 'rectangle',
          x: 120,
          y: 80,
          width: 200,
          height: 120,
          index: 'a0',
          version: 3,
          isDeleted: false,
        },
        {
          id: 'p8Lq2',
          type: 'image',
          x: 400,
          y: 80,
          width: 320,
          height: 180,
          index: 'a1',
          fileId: 'f3a9c1d27b',
          isDeleted: false,
        },
      ],
      appState: {},
      files: {
        f3a9c1d27b: {
          id: 'f3a9c1d27b',
          mimeType: 'image/png',
          created: 1761902100000,
          url: `/public/v1/boards/${EXAMPLE_IDS.BOARD_ID}/files/f3a9c1d27b`,
        },
      },
    },
    errors: [404],
  })
  @ApiParam({ name: 'id', format: 'uuid', example: EXAMPLE_IDS.BOARD_ID })
  async elements(@AccessToken() token: string, @Param('id', uuid) id: string): Promise<SceneShape> {
    const state = await this.backend.getBoardDocument(token, id);
    return state === null ? emptyScene() : sceneOf(state, (fileId) => fileUrl(id, fileId));
  }

  @Put(':id/elements')
  @PublicRoute({
    scope: 'boards:write',
    summary: 'Replace the elements of a board',
    description:
      'Editors and owners. The board gets exactly the elements of the body: each one is written whole (with defaults for the ' +
      'fields it leaves out), every element of the board the body lacks is deleted, and one the body has unchanged is left ' +
      'alone. The write is merged into the live board, so everybody who has it open sees it at once; it is stored before the ' +
      'answer, and it sends `board.content.changed` to the webhooks like an edit in the browser. Limits as for a person: ' +
      'at most 20000 elements on a board and a board of at most 8 MiB (`422`).',
    status: 200,
    type: ElementsWritten,
    example: { changed: 2, deleted: 5 },
    errors: ELEMENTS_WRITE_ERRORS,
  })
  @ApiParam({ name: 'id', format: 'uuid', example: EXAMPLE_IDS.BOARD_ID })
  @ApiBody({ type: ElementsBody, examples: { scene: { value: ELEMENTS_EXAMPLE } } })
  async replaceElements(
    @AccessToken() token: string,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ): Promise<ElementsWritten> {
    return this.backend.writeBoardElements(token, id, 'replace', elementsFrom(body));
  }

  @Patch(':id/elements')
  @PublicRoute({
    scope: 'boards:write',
    summary: 'Add, change or delete elements of a board',
    description:
      'Editors and owners. Each element of the body is added (a new `id`, with its `type`) or changed: only the fields it ' +
      'names change, so `{"id":"k3Jd9","x":300}` moves one. `{"id":"k3Jd9","isDeleted":true}` deletes one; the type of an ' +
      'element cannot change. Elements the body does not name stay as they are. Merged into the live board, stored before ' +
      'the answer, and announced to webhooks, as with `PUT`; the same limits.',
    status: 200,
    type: ElementsWritten,
    example: { changed: 1, deleted: 0 },
    errors: ELEMENTS_WRITE_ERRORS,
  })
  @ApiParam({ name: 'id', format: 'uuid', example: EXAMPLE_IDS.BOARD_ID })
  @ApiBody({
    type: ElementsBody,
    examples: {
      move: { value: { elements: [{ id: 'k3Jd9', x: 300 }] } },
      add: {
        value: { elements: [{ id: 'Tq7mZ', type: 'text', x: 140, y: 100, text: 'Keep doing' }] },
      },
      delete: { value: { elements: [{ id: 'k3Jd9', isDeleted: true }] } },
    },
  })
  async mergeElements(
    @AccessToken() token: string,
    @Param('id', uuid) id: string,
    @Body() body: unknown,
  ): Promise<ElementsWritten> {
    return this.backend.writeBoardElements(token, id, 'merge', elementsFrom(body));
  }

  @Get(':id/files/:fileId')
  @PublicRoute({
    scope: 'boards:read',
    summary: 'Read a file of a board',
    description:
      'The bytes of an image of the board, as linked from its elements (`files.<id>.url`).',
    status: 200,
    binary: 'image/*',
    errors: [404],
  })
  @ApiParam({ name: 'id', format: 'uuid', example: EXAMPLE_IDS.BOARD_ID })
  @ApiParam({ name: 'fileId', example: 'f3a9c1d27b' })
  async file(
    @AccessToken() token: string,
    @Param('id', uuid) id: string,
    @Param('fileId') fileId: string,
    @Res() response: Response,
  ): Promise<void> {
    if (!FILE_ID.test(fileId)) {
      throw new NotFoundException();
    }
    const file = await this.backend.getFile(token, id, fileId);
    response.status(HttpStatus.OK).set(file.headers);
    await pipeline(file.stream, response);
  }

  private created(response: Response, board: Board): PublicBoard {
    response.setHeader('Location', `${PUBLIC_PREFIX}/boards/${board.id}`);
    response.setHeader('ETag', boardEtag(board));
    return toPublicBoard(board);
  }
}

export function fileUrl(boardId: string, fileId: string): string {
  return `${PUBLIC_PREFIX}/boards/${boardId}/files/${encodeURIComponent(fileId)}`;
}
