import type { ElementChange } from '@elysion/board-fields';
import * as z from 'zod/v4';
import type { Settings } from './settings.js';

/** A call that gave no answer to use. The message is for the agent and the person: it never has the token in it. */
export class ElysionError extends Error {}

const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), next: z.string().nullable() });

const ME = z.object({ scopes: z.array(z.string()) });
const BOARD = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  roomId: z.string().nullable(),
});
const BOARDS = page(BOARD);
const ROOMS = page(
  z.object({ id: z.string(), name: z.string(), createdAt: z.string(), role: z.string() }),
);
const TEMPLATES = page(
  z.object({ id: z.string(), name: z.string(), description: z.string(), builtIn: z.boolean() }),
);
const SCENE = z.object({ elements: z.array(z.unknown()) });
const WRITTEN = z.object({ changed: z.number() });

export interface PageQuery {
  limit: number;
  cursor?: string | undefined;
}

export interface NewBoard {
  name: string;
  templateId?: string | undefined;
  language?: string | undefined;
  roomId?: string | undefined;
}

export interface ElysionClient {
  me(): Promise<z.infer<typeof ME>>;
  /** Newest first. */
  listBoards(query: PageQuery & { roomId?: string | undefined }): Promise<z.infer<typeof BOARDS>>;
  /** Newest first. */
  listRooms(query: PageQuery): Promise<z.infer<typeof ROOMS>>;
  listTemplates(
    query: PageQuery & { language?: string | undefined },
  ): Promise<z.infer<typeof TEMPLATES>>;
  /** The board as an Excalidraw scene, as it was saved last. */
  readElements(boardId: string): Promise<z.infer<typeof SCENE>>;
  /** `url` is the address of the board in the app. */
  createBoard(board: NewBoard): Promise<z.infer<typeof BOARD> & { url: string }>;
  /** Adds and changes elements in one write, all or nothing. It refuses to delete: no tool does that. */
  writeElements(boardId: string, elements: readonly ElementChange[]): Promise<void>;
}

const DEFAULT_TIMEOUT_MS = 30_000;
/** The client waits for the start of the program, so its first question waits less. */
const START_TIMEOUT_MS = 10_000;

const NO_BOARD =
  'There is no such board, or the person is not a member of it. list_boards has the ids of their boards.';

const NOT_THE_API =
  'The answer is not one of the public API of Elysion. Check that ELYSION_URL is the address of an Elysion, and that this Elysion is not older than this program.';

/** The seconds to wait after a 429. `Retry-After` can also be a date, which no part of Elysion sends. */
function waitingSeconds(headers: Headers): number {
  const seconds = [headers.get('Retry-After'), headers.get('RateLimit-Reset')]
    .map((value) => (value !== null && /^\d{1,6}$/.test(value.trim()) ? Number(value) : undefined))
    .find((value) => value !== undefined);
  return seconds ?? 60;
}

async function codeOf(response: Response): Promise<unknown> {
  const problem = z
    .object({ code: z.unknown() })
    .safeParse(await response.json().catch(() => undefined));
  return problem.data?.code;
}

/** What a refusal means for one call, by status; the others mean the same everywhere. */
type Meanings = Readonly<Record<number, string>>;

async function refusal(response: Response, meanings: Meanings): Promise<ElysionError> {
  const { status, headers } = response;
  if (status >= 300 && status < 400) {
    const location = headers.get('Location') ?? '';
    // A relative address stays on this origin, so there is nothing to name.
    const target = URL.canParse(location) ? ` (${new URL(location).origin})` : '';
    return new ElysionError(
      `Elysion redirects to another address${target}. The token is not sent there. If that address is right, set ELYSION_URL to it.`,
    );
  }
  const code = status === 403 ? await codeOf(response) : undefined;
  const meaning = meanings[status];
  if (meaning !== undefined && code !== 'account-deactivated') return new ElysionError(meaning);
  switch (status) {
    case 400:
      return new ElysionError(
        'Elysion refused the input. A cursor has to be the "next" of an earlier result of the same tool with the same input.',
      );
    case 401:
      return new ElysionError(
        'Elysion does not accept the access token: it has expired, was revoked or is not complete. The person has to make a new one in Elysion (menu under their name, "Access tokens"), put it into the settings of this program and start it again.',
      );
    case 403:
      return code === 'account-deactivated'
        ? new ElysionError(
            'The Elysion account that the access token belongs to was deactivated. An administrator of Elysion can activate it.',
          )
        : new ElysionError(
            'The access token may not do this: it lacks the scope "boards:read", or the person lacks the right.',
          );
    case 404:
      return new ElysionError(NOT_THE_API);
    case 429: {
      const seconds = waitingSeconds(headers);
      return new ElysionError(
        `Too many requests to Elysion. Wait ${seconds} seconds, then try again.`,
      );
    }
    default:
      return new ElysionError(
        status >= 500
          ? `Elysion cannot answer at the moment (status ${status}). Try again later.`
          : `Elysion refused the request (status ${status}).`,
      );
  }
}

/** Why no answer came. The message of the error itself is left out: nobody guarantees what is in it. */
function noAnswer(error: unknown, timeoutMs: number): ElysionError {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return new ElysionError(
      `Elysion did not answer within ${timeoutMs / 1000} seconds. Try again later.`,
    );
  }
  const cause = error instanceof Error ? error.cause : undefined;
  const code = cause instanceof Error && 'code' in cause ? cause.code : undefined;
  const reason = typeof code === 'string' && /^\w+$/.test(code) ? ` (${code})` : '';
  return new ElysionError(
    `Elysion cannot be reached${reason}. Check ELYSION_URL and the network connection, or try again later.`,
  );
}

/** The only way to Elysion: `/public/v1` of the configured origin. */
export function createElysionClient(
  { origin, token }: Settings,
  fetch: typeof globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): ElysionClient {
  async function request<T extends z.ZodType>(
    path: string,
    schema: T,
    {
      query = {},
      write,
      meanings = {},
      limitMs = timeoutMs,
    }: {
      query?: Record<string, string | number | undefined>;
      /** A request that changes something; `check` says how to find out whether it did when no answer tells. */
      write?: { method: 'POST' | 'PATCH'; body: object; check: string };
      meanings?: Meanings;
      limitMs?: number;
    } = {},
  ): Promise<z.output<T>> {
    const url = new URL(`/public/v1${path}`, origin);
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }
    const uncertain = (error: ElysionError) =>
      write ? new ElysionError(`${error.message} ${write.check}`) : error;
    let response: Response;
    let text: string;
    try {
      response = await fetch(url, {
        ...(write && { method: write.method, body: JSON.stringify(write.body) }),
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(write && { 'Content-Type': 'application/json' }),
        },
        // Never followed, so that the token stays with this origin.
        redirect: 'manual',
        // Holds for the body too.
        signal: AbortSignal.timeout(limitMs),
      });
      if (!response.ok) {
        const refused = await refusal(response, meanings);
        // A server behind the first one can have done its part before the failure.
        throw response.status >= 500 && !(response.status in meanings)
          ? uncertain(refused)
          : refused;
      }
      text = await response.text();
    } catch (error) {
      throw error instanceof ElysionError ? error : uncertain(noAnswer(error, limitMs));
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      // For example the page of the app, which answers at addresses it does not know.
      throw uncertain(new ElysionError(NOT_THE_API));
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw uncertain(new ElysionError(NOT_THE_API));
    return parsed.data;
  }

  return {
    me: () => request('/me', ME, { limitMs: Math.min(timeoutMs, START_TIMEOUT_MS) }),
    listBoards: ({ limit, cursor, roomId }) =>
      request('/boards', BOARDS, { query: { limit, cursor, roomId } }),
    listRooms: ({ limit, cursor }) => request('/rooms', ROOMS, { query: { limit, cursor } }),
    listTemplates: ({ limit, cursor, language }) =>
      request('/templates', TEMPLATES, { query: { limit, cursor, language } }),
    readElements: (boardId) =>
      request(`/boards/${encodeURIComponent(boardId)}/elements`, SCENE, {
        meanings: { 404: NO_BOARD },
      }),
    async createBoard({ name, templateId, language, roomId }) {
      const board = await request('/boards', BOARD, {
        write: {
          method: 'POST',
          body: { name, templateId, language, roomId },
          check:
            'It is not certain whether the board was made: look with list_boards before you try again.',
        },
        meanings: {
          400: 'Elysion refused the input: check the name, the template, the language and the room. No board was made.',
          403: 'No board was made: the access token lacks the scope "boards:write", or the person is not an editor or owner of the room.',
          404: 'No board was made: there is no such template or room, or the person may not see it. list_templates and list_rooms have the ids.',
          409: 'No board was made: the person owns as many boards as one person may.',
          422: 'No board was made: this template cannot become a board through the API. It has images or other elements that the API does not write, or is too large. The person can use it in the app.',
          503: 'No board was made: Elysion cannot write its content at the moment. Try again later.',
        },
      });
      return { ...board, url: new URL(`/board/${encodeURIComponent(board.id)}`, origin).href };
    },
    async writeElements(boardId, elements) {
      if (elements.some((element) => 'isDeleted' in element)) {
        throw new Error('A tool tried to delete an element.');
      }
      await request(`/boards/${encodeURIComponent(boardId)}/elements`, WRITTEN, {
        write: {
          method: 'PATCH',
          body: { elements },
          check:
            'It is not certain whether the board was changed: look with read_board before you try again.',
        },
        meanings: {
          400: 'Nothing was written: Elysion refused the elements.',
          403: 'Nothing was written: the access token lacks the scope "boards:write", or the person may only look at this board.',
          404: NO_BOARD,
          413: 'Nothing was written: it is too much for one call. Use fewer or shorter texts.',
          422: 'Nothing was written: the board would be larger than a board may be.',
        },
      });
    },
  };
}
