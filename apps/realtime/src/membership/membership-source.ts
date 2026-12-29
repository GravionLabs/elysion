import { REQUEST_ID_HEADER, currentRequestId } from '@elysion/node-logging';
import { BOARD_ROLES, type BoardRole } from '@elysion/shared-types';
import type { InternalTokenSigner } from '../auth/internal-token-signer.js';

/**
 * Where the realtime service learns what role people have on a board *now*. The WS token carries the role at the
 * moment it was issued, and a socket outlives its token, so {@link MembershipWatcher} asks again while the socket is
 * open (#772).
 */
export abstract class MembershipSource {
  /**
   * The roles of these people on the board, by subject; `null` for a person who has none any more (removed, the board
   * deleted, or never a member). Somebody the answer says nothing usable about is not in the map, and it rejects when
   * the answer cannot be had: the caller then keeps what it knows.
   */
  abstract rolesOf(
    boardId: string,
    subs: readonly string[],
  ): Promise<ReadonlyMap<string, BoardRole | null>>;
}

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * The business backend's `POST /internal/boards/{id}/access` (ADR 0017: the service's own token, nothing else opens it).
 * Every status but `200` is a failure, `404` and `405` too: a backend of the version before does not know the route, and
 * a board that does not exist is a `200` with no role for each.
 */
export class HttpMembershipSource extends MembershipSource {
  private readonly baseUrl: string;

  constructor(
    private readonly tokens: InternalTokenSigner,
    baseUrl = process.env.BUSINESS_BACKEND_URL ?? 'http://localhost:5174',
  ) {
    super();
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async rolesOf(
    boardId: string,
    subs: readonly string[],
  ): Promise<ReadonlyMap<string, BoardRole | null>> {
    const requestId = currentRequestId();
    const response = await fetch(
      `${this.baseUrl}/internal/boards/${encodeURIComponent(boardId)}/access`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${await this.tokens.current()}`,
          ...(requestId === undefined ? {} : { [REQUEST_ID_HEADER]: requestId }),
        },
        body: JSON.stringify({ subjects: subs }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    if (response.status !== 200) {
      throw new Error(`Membership check answered ${response.status}, expected 200`);
    }
    return parseRoles(await response.json());
  }
}

/** Only an explicit `null` is "no role": an entry without a role, or with one this version does not know, is left out. */
function parseRoles(body: unknown): Map<string, BoardRole | null> {
  const entries = (body as { roles?: unknown } | null)?.roles;
  if (!Array.isArray(entries)) {
    throw new Error('Membership check answered without a list of roles');
  }
  const roles = new Map<string, BoardRole | null>();
  for (const entry of entries as ({ subject?: unknown; role?: unknown } | null)[]) {
    if (typeof entry?.subject !== 'string') {
      continue;
    }
    if (entry.role === null) {
      roles.set(entry.subject, null);
    } else if (typeof entry.role === 'string') {
      const name = entry.role.toLowerCase();
      const role = BOARD_ROLES.find((known) => known === name);
      if (role !== undefined) {
        roles.set(entry.subject, role);
      }
    }
  }
  return roles;
}
