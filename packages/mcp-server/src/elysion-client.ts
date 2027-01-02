import * as z from 'zod/v4';
import type { Settings } from './settings.js';

/** A call that gave no answer to use. The message is for the agent and the person: it never has the token in it. */
export class ElysionError extends Error {}

const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), next: z.string().nullable() });

const ME = z.object({ scopes: z.array(z.string()) });
const BOARDS = page(
  z.object({
    id: z.string(),
    name: z.string(),
    createdAt: z.string(),
    roomId: z.string().nullable(),
  }),
);
const ROOMS = page(
  z.object({ id: z.string(), name: z.string(), createdAt: z.string(), role: z.string() }),
);
const TEMPLATES = page(
  z.object({ id: z.string(), name: z.string(), description: z.string(), builtIn: z.boolean() }),
);
const SCENE = z.object({ elements: z.array(z.unknown()) });

export interface PageQuery {
  limit: number;
  cursor?: string | undefined;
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
}

const DEFAULT_TIMEOUT_MS = 30_000;
/** The client waits for the start of the program, so its first question waits less. */
const START_TIMEOUT_MS = 10_000;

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

async function refusal(response: Response, notFound: string): Promise<ElysionError> {
  const { status, headers } = response;
  if (status >= 300 && status < 400) {
    const location = headers.get('Location') ?? '';
    // A relative address stays on this origin, so there is nothing to name.
    const target = URL.canParse(location) ? ` (${new URL(location).origin})` : '';
    return new ElysionError(
      `Elysion redirects to another address${target}. The token is not sent there. If that address is right, set ELYSION_URL to it.`,
    );
  }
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
      return (await codeOf(response)) === 'account-deactivated'
        ? new ElysionError(
            'The Elysion account that the access token belongs to was deactivated. An administrator of Elysion can activate it.',
          )
        : new ElysionError(
            'The access token may not do this: it lacks the scope "boards:read", or the person lacks the right.',
          );
    case 404:
      return new ElysionError(notFound);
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
  async function get<T extends z.ZodType>(
    path: string,
    schema: T,
    {
      query = {},
      notFound = NOT_THE_API,
      limitMs = timeoutMs,
    }: {
      query?: Record<string, string | number | undefined>;
      notFound?: string;
      limitMs?: number;
    } = {},
  ): Promise<z.output<T>> {
    const url = new URL(`/public/v1${path}`, origin);
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(name, String(value));
    }
    let response: Response;
    let text: string;
    try {
      response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        // Never followed, so that the token stays with this origin.
        redirect: 'manual',
        // Holds for the body too.
        signal: AbortSignal.timeout(limitMs),
      });
      if (!response.ok) throw await refusal(response, notFound);
      text = await response.text();
    } catch (error) {
      throw error instanceof ElysionError ? error : noAnswer(error, limitMs);
    }
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      // For example the page of the app, which answers at addresses it does not know.
      throw new ElysionError(NOT_THE_API);
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new ElysionError(NOT_THE_API);
    return parsed.data;
  }

  return {
    me: () => get('/me', ME, { limitMs: Math.min(timeoutMs, START_TIMEOUT_MS) }),
    listBoards: ({ limit, cursor, roomId }) =>
      get('/boards', BOARDS, { query: { limit, cursor, roomId } }),
    listRooms: ({ limit, cursor }) => get('/rooms', ROOMS, { query: { limit, cursor } }),
    listTemplates: ({ limit, cursor, language }) =>
      get('/templates', TEMPLATES, { query: { limit, cursor, language } }),
    readElements: (boardId) =>
      get(`/boards/${encodeURIComponent(boardId)}/elements`, SCENE, {
        notFound:
          'There is no such board, or the person is not a member of it. list_boards has the ids of their boards.',
      }),
  };
}
