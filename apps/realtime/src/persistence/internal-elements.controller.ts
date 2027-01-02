import type { IncomingMessage } from 'node:http';
import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  PayloadTooLargeException,
  Post,
  Req,
  UnauthorizedException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { InternalCallVerifier, InvalidInternalCallError } from '../auth/internal-call-verifier.js';
import {
  ElementsRejectedError,
  type WriteElementsResult,
  type WriteMode,
} from '../yjs/write-elements.js';
import { YjsRoomRegistry } from '../yjs/yjs-room-registry.js';

/**
 * The media type of the backend's call. Not `application/json` on purpose: the global JSON parser (1 MiB) leaves the body alone,
 * and it is read here, after the service token was checked, up to {@link MAX_BODY_BYTES}.
 */
export const ELEMENTS_MEDIA_TYPE = 'application/vnd.elysion.elements+json';

/** The public API takes 1 MiB (`apps/bff/src/http-limits.ts`); the backend's wrapping adds a few bytes. */
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

export interface ElementsRequest {
  mode: WriteMode;
  elements: unknown;
  /** The agenda of a template, checked item by item when it is planned; absent: the board's stays. */
  agenda?: unknown[];
}

/**
 * The body of the backend's call: the mode, the list (checked element by element when it is planned) and optionally an agenda;
 * `null` when not valid.
 */
export function parseElementsRequest(body: unknown): ElementsRequest | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const { mode, elements, agenda } = body as Record<string, unknown>;
  if (mode !== 'replace' && mode !== 'merge') return null;
  if (!Array.isArray(elements)) return null;
  if (agenda === undefined) return { mode, elements };
  return Array.isArray(agenda) ? { mode, elements, agenda } : null;
}

/** Reads the whole body as text, refusing more than `limit` bytes. */
export async function readBody(request: AsyncIterable<unknown>, limit: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += bytes.byteLength;
    if (size > limit) throw new PayloadTooLargeException(`The body is larger than ${limit} bytes.`);
    chunks.push(bytes);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * The business backend writes elements of a board for the public API (#961): it has checked the caller's role, this merges the
 * elements into the live document, as a restore does (ADR 0032), and stores the board before it answers. 200 with what changed
 * and whether the board is stored;
 * 400 for a malformed element, 413 for a body over the limit, 422 for a write over a limit of the board. Not routed at the edge;
 * the service token is the only way in.
 */
@Controller('internal/boards')
export class InternalElementsController {
  constructor(
    private readonly verifier: InternalCallVerifier,
    private readonly registry: YjsRoomRegistry,
  ) {}

  @Post(':boardId/elements')
  @HttpCode(HttpStatus.OK)
  async write(
    @Headers('authorization') authorization: string | undefined,
    @Headers('content-type') contentType: string | undefined,
    @Param('boardId', new ParseUUIDPipe()) boardId: string,
    @Req() request: IncomingMessage,
  ): Promise<WriteElementsResult & { stored: boolean }> {
    try {
      await this.verifier.verify(authorization);
    } catch (error) {
      if (error instanceof InvalidInternalCallError) throw new UnauthorizedException();
      throw error;
    }
    if (contentType?.split(';')[0].trim().toLowerCase() !== ELEMENTS_MEDIA_TYPE) {
      throw new UnsupportedMediaTypeException();
    }
    let body: unknown;
    try {
      body = JSON.parse(await readBody(request, MAX_BODY_BYTES));
    } catch (error) {
      if (error instanceof SyntaxError) throw new BadRequestException('The body is not JSON.');
      throw error;
    }
    const parsed = parseElementsRequest(body);
    if (!parsed) {
      throw new BadRequestException(
        'The body needs a mode (replace or merge) and elements; an agenda must be a list.',
      );
    }
    try {
      return await this.registry.writeElements(
        boardId,
        parsed.mode,
        parsed.elements,
        parsed.agenda,
      );
    } catch (error) {
      if (error instanceof ElementsRejectedError) {
        throw error.reason === 'limit'
          ? new UnprocessableEntityException(error.message)
          : new BadRequestException(error.message);
      }
      throw error;
    }
  }
}
