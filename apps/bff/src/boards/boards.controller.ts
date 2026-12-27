import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import type { BoardRole } from '@elysion/shared-types';
import { AccessToken } from '../auth/access-token.decorator.js';
import { Board, BusinessBackendClient } from './business-backend.client.js';
import { isUuid } from './request-parsing.js';

/** A board as the UI wants it: the backend's fields plus the route that opens it. */
export interface BoardResponse extends Board {
  path: string;
}

// An id that is not a UUID cannot exist, so it is a 404 without asking the backend.
const boardId = new ParseUUIDPipe({ errorHttpStatusCode: HttpStatus.NOT_FOUND });

export function toResponse(board: Board): BoardResponse {
  return { ...board, path: `/board/${board.id}` };
}

/** The name lives in the body; its length rules belong to the business backend, which answers 400. */
function nameFrom(body: unknown): string {
  const name = (body as { name?: unknown } | null)?.name;
  if (typeof name !== 'string') {
    throw new BadRequestException('A board needs a name.');
  }
  return name;
}

@Controller('api/boards')
export class BoardsController {
  constructor(private readonly backend: BusinessBackendClient) {}

  @Get()
  async list(
    @AccessToken() token: string,
    @Query('query') query?: string,
  ): Promise<BoardResponse[]> {
    // `?query=` twice arrives as an array; only a single string is a search.
    const search = typeof query === 'string' ? query.trim().slice(0, 100) : undefined;
    return (await this.backend.listBoards(token, search)).map(toResponse);
  }

  @Get(':id')
  async get(
    @AccessToken() token: string,
    @Param('id', boardId) id: string,
  ): Promise<BoardResponse> {
    return toResponse(await this.backend.getBoard(token, id));
  }

  /**
   * What the caller may do on a board (`owner`, `editor` or `viewer`), for the shell to decide what to show: Share
   * for owners, a read-only canvas for viewers. 404 without a role, like every board route. Only a hint for the
   * interface: the backend and the realtime service enforce it. `userId` is the caller's user id in the business
   * backend, which the shell gives the canvas so it knows the mentions of them (#1120).
   */
  @Get(':id/membership/me')
  async membership(
    @AccessToken() token: string,
    @Param('id', boardId) id: string,
  ): Promise<{ boardId: string; role: BoardRole; userId?: string }> {
    const membership = await this.backend.getMyMembership(token, id);
    if (membership === null) {
      throw new NotFoundException();
    }
    return { boardId: id, ...membership };
  }

  /** The caller opened the board (the overview sorts by it); the backend ignores repeats within minutes. */
  /** The last entries of the audit log about the board (#669), for its owners; the backend decides who may read them. */
  @Get(':id/history')
  history(@AccessToken() token: string, @Param('id', boardId) id: string): Promise<unknown> {
    return this.backend.boardHistory(token, id);
  }

  @Post(':id/open')
  @HttpCode(HttpStatus.NO_CONTENT)
  async open(@AccessToken() token: string, @Param('id', boardId) id: string): Promise<void> {
    await this.backend.openBoard(token, id);
  }

  /** Stars the board for the caller. */
  @Put(':id/favorite')
  @HttpCode(HttpStatus.NO_CONTENT)
  async favorite(@AccessToken() token: string, @Param('id', boardId) id: string): Promise<void> {
    await this.backend.setFavorite(token, id, true);
  }

  @Delete(':id/favorite')
  @HttpCode(HttpStatus.NO_CONTENT)
  async unfavorite(@AccessToken() token: string, @Param('id', boardId) id: string): Promise<void> {
    await this.backend.setFavorite(token, id, false);
  }

  @Post()
  async create(@AccessToken() token: string, @Body() body: unknown): Promise<BoardResponse> {
    return toResponse(await this.backend.createBoard(token, nameFrom(body)));
  }

  /**
   * The sample board of the first run (#960): `201` with it the first time a person asks, `204` every later time. `language`
   * (`en` or `de`, the interface's) names the board; anything else is English.
   */
  @Post('sample')
  async sample(
    @AccessToken() token: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<BoardResponse | undefined> {
    const language = (body as { language?: unknown } | null)?.language;
    const board = await this.backend.createSampleBoard(token, language === 'de' ? 'de' : 'en');
    if (board === null) {
      response.status(HttpStatus.NO_CONTENT);
      return undefined;
    }
    return toResponse(board);
  }

  /**
   * Takes the template the board's canvas is to start with off the board: `200` with `{ templateId }` for the first writer who
   * asks, who applies it; `204` when there is none. A viewer gets `403`.
   */
  @Delete(':id/starter-template')
  async takeStarterTemplate(
    @AccessToken() token: string,
    @Param('id', boardId) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ templateId: string } | undefined> {
    const templateId = await this.backend.takeStarterTemplate(token, id);
    if (templateId === null) {
      response.status(HttpStatus.NO_CONTENT);
      return undefined;
    }
    return { templateId };
  }

  @Patch(':id')
  async rename(
    @AccessToken() token: string,
    @Param('id', boardId) id: string,
    @Body() body: unknown,
  ): Promise<BoardResponse> {
    return toResponse(await this.backend.renameBoard(token, id, nameFrom(body)));
  }

  @Post(':id/duplicate')
  async duplicate(
    @AccessToken() token: string,
    @Param('id', boardId) id: string,
  ): Promise<BoardResponse> {
    return toResponse(await this.backend.duplicateBoard(token, id));
  }

  /**
   * Puts the board in a room, or takes it out (`{ "roomId": null }`): the backend needs write access on the board
   * and Editor in the room (404 for a room the caller has no role in, 403 for a viewer).
   */
  @Put(':id/room')
  async move(
    @AccessToken() token: string,
    @Param('id', boardId) id: string,
    @Body() body: unknown,
  ): Promise<BoardResponse> {
    const roomId = (body as { roomId?: unknown } | null)?.roomId;
    if (roomId !== null && typeof roomId !== 'string') {
      throw new BadRequestException('Say which room, or null to take the board out of its room.');
    }
    if (roomId !== null && !isUuid(roomId)) {
      throw new NotFoundException('The room does not exist.');
    }
    return toResponse(await this.backend.moveBoard(token, id, roomId));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@AccessToken() token: string, @Param('id', boardId) id: string): Promise<void> {
    await this.backend.deleteBoard(token, id);
  }
}
