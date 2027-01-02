import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { REQUEST_ID_HEADER, currentRequestId } from '@elysion/node-logging';
import type { BoardRole } from '@elysion/shared-types';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GatewayTimeoutException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  PreconditionFailedException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';

/** Base URL of the business backend, e.g. `http://localhost:5174`. */
export const BUSINESS_BACKEND_URL = Symbol('BUSINESS_BACKEND_URL');

/** A board as the business backend's Board API returns it. */
export interface Board {
  id: string;
  name: string;
  createdAt: string;
  /** The room the board is in, or null (ADR 0019). */
  roomId: string | null;
  /** When the board's preview picture was stored, or null when it has none (#729); `hasThumbnail` says the same. */
  thumbnailUpdatedAt?: string | null;
  hasThumbnail?: boolean;
  /** When the caller last opened the board, or null (#730). */
  lastOpenedAt?: string | null;
  /** Whether the caller starred the board (#730). */
  isFavorite?: boolean;
  /** The template the board's canvas is to start with (the sample board's, #960), or null. */
  starterTemplateId?: string | null;
  /** When the content was last saved, or null when never (#1282). */
  contentUpdatedAt?: string | null;
}

/** A version of a board in its history (ADR 0032); `author` is null for an automatic one. */
export interface BoardSnapshot {
  id: string;
  kind: 'Manual' | 'Auto' | 'BeforeRestore';
  name: string | null;
  author: string | null;
  createdAt: string;
  sizeBytes: number;
  elementCount: number | null;
}

/** The answer to a restore (ADR 0032, #847): the "Before restore" version that was kept first, or `null`. */
export interface RestoreSnapshotResult {
  before: BoardSnapshot | null;
}

/** A person in a voting: `id` is the identity-provider subject, the id the canvas knows (#732). */
export interface VotingPerson {
  id: string;
  name: string;
}

/**
 * A dot voting as the backend returns it to this caller (ADR 0029): the caller's own votes, never another person's targets
 * while it is open; `placed` (open) says how many votes each person has placed, `result` (closed) the votes per element.
 */
export interface Voting {
  id: string;
  name: string;
  votesPerPerson: number;
  status: 'open' | 'closed';
  named: boolean;
  startedBy: VotingPerson;
  startedAt: string;
  closedAt: string | null;
  myVotes: number;
  myElementVotes: Record<string, number>;
  placed?: Record<string, number>;
  result?: Array<{ elementId: string; count: number; voters?: VotingPerson[] }>;
  /** The only elements that can be voted on; missing when every element can (#1307). */
  elementIds?: string[];
}

/** What the caller sends to start a voting. */
export interface StartVotingInput {
  name?: string;
  votesPerPerson?: number;
  named?: boolean;
  /** Limits the voting to these elements; missing or empty means every element. */
  elementIds?: string[];
}

/** An active invitation link as the list shows it (#734): never the token. */
export interface Invitation {
  id: string;
  role: 'Editor' | 'Viewer';
  expiresAt: string;
  maxUses: number | null;
  uses: number;
  createdAt: string;
}

/** The answer to making a link: the one time the token is shown. */
export interface CreatedInvitation extends Invitation {
  token: string;
  url: string | null;
}

/** What the caller sends to make a link; the limits (1 to 720 hours, 1 to 1000 uses) belong to the business backend, which answers 400. */
export interface CreateInvitationInput {
  role?: string;
  expiresInHours?: number;
  maxUses?: number;
}

/** What following a link did: the board or room and the role the person has there now. */
export interface AcceptedInvitation {
  kind: 'board' | 'room';
  id: string;
  role: 'Owner' | 'Editor' | 'Viewer';
}

/** A room as the business backend's room API returns it: `role` is the caller's role in it. */
export interface Room {
  id: string;
  name: string;
  createdAt: string;
  role: 'Owner' | 'Editor' | 'Viewer';
}

/** A template in the list of the backend's template catalog: no scene. */
export interface TemplateSummary {
  id: string;
  name: string;
  description: string;
  isBuiltIn: boolean;
  createdAt: string;
  /** The group of a built-in template (`basics`, `retrospectives`, `planning`), null for a user's own (#1367). */
  group?: string | null;
}

/** One template with its scene, the text of an `.excalidraw` file. */
export interface Template extends TemplateSummary {
  scene: string;
}

/** A member of a board or of a room, as the business backend's member APIs return it. */
export interface BoardMember {
  userId: string;
  displayName: string;
  email: string | null;
  role: 'Owner' | 'Editor' | 'Viewer';
}

/** A group as the business backend returns it: no members; `source` says whether the identity provider owns them (ADR 0027). */
export interface Group {
  id: string;
  name: string;
  source: 'Local' | 'IdentityProvider';
}

/** A group's role in a room. */
/** A person found by the people search: enough to recognise them and to add them as a member. */
export interface DirectoryUser {
  id: string;
  displayName: string;
  email: string | null;
  /** An integration (a Keycloak service account, #851), not a person. */
  isIntegration?: boolean;
}

export interface RoomGroup {
  groupId: string;
  name: string;
  role: 'Owner' | 'Editor' | 'Viewer';
}

const TIMEOUT_MS = 5000;
/** A file moves as one stream, so it gets longer than a JSON call: 10 MiB over a slow link. */
const FILE_TIMEOUT_MS = 60_000;

/**
 * A write of elements (#961), a board from a template (#1386) and a restore (#847, #962) wait for the realtime service to load, merge and store the board: the
 * backend gives it 30 seconds. A shorter wait here would answer 504 for a change that still happens, and a script would repeat it.
 */
const LIVE_BOARD_TIMEOUT_MS = 35_000;

/** A duplicate and "open as new board" (#1079): the backend copies the files of the board before it answers. */
const COPY_BOARD_TIMEOUT_MS = 60_000;

/** Deleting a board (#1079): the backend deletes its files before it answers. */
const DELETE_BOARD_TIMEOUT_MS = 60_000;

/** "Save version" (#1079): the backend first waits up to 5 seconds for the realtime service to save, then stores the version. */
const SAVE_VERSION_TIMEOUT_MS = 15_000;

/** A file of a board as the business backend streams it: the headers worth passing on, and the bytes. */
export interface BackendFile {
  headers: Record<string, string>;
  stream: Readable;
}

/** What the browser needs to cache and show a file safely; everything else of the backend's answer stays here. */
const FILE_RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'cache-control',
  'etag',
  'x-content-type-options',
  'content-security-policy',
];

/**
 * Talks to the business backend's Board API on behalf of the signed-in user: every call carries the user's
 * access token, and the backend decides what that user may do. Its failures become the HTTP errors the BFF
 * answers with: 401, 403 and 404 stay as they are (a board the user has no role on is a 404 there, by design), a
 * rejected name stays 400 (with the backend's message), a call that ran out of time is a 504 (the backend may
 * still finish it, #1079), and anything else, including an unreachable backend, is a 502.
 */
@Injectable()
export class BusinessBackendClient {
  constructor(@Inject(BUSINESS_BACKEND_URL) private readonly baseUrl: string) {}

  /** The caller's boards; `query` keeps those whose name contains it (ignoring case). */
  listBoards(token: string, query?: string): Promise<Board[]> {
    const search = query ? `?query=${encodeURIComponent(query)}` : '';
    return this.request<Board[]>(token, 'GET', `/boards${search}`);
  }

  /** Records that the caller opened the board (the backend writes at most every few minutes). */
  openBoard(token: string, id: string): Promise<void> {
    return this.request<void>(token, 'POST', backendPath`/boards/${id}/open`);
  }

  /** Stars the board for the caller, or takes the star away. */
  setFavorite(token: string, id: string, favorite: boolean): Promise<void> {
    return this.request<void>(
      token,
      favorite ? 'PUT' : 'DELETE',
      backendPath`/boards/${id}/favorite`,
    );
  }

  getBoard(token: string, id: string): Promise<Board> {
    return this.request<Board>(token, 'GET', backendPath`/boards/${id}`);
  }

  /**
   * Makes a board. With `templateId` the backend waits for the realtime service to write its content (#1386); `language` is that
   * of a built-in template.
   */
  createBoard(
    token: string,
    name: string,
    options: { templateId?: string; language?: string; roomId?: string } = {},
  ): Promise<Board> {
    return this.request<Board>(
      token,
      'POST',
      '/boards',
      { name, ...options },
      options.templateId === undefined ? undefined : LIVE_BOARD_TIMEOUT_MS,
    );
  }

  /**
   * Makes the caller's sample board, "Welcome to Elysion", the first time they ask (#960); `null` every later time and when the
   * backend makes none (the setting is off). `language` names the board.
   */
  async createSampleBoard(token: string, language: string): Promise<Board | null> {
    return (
      (await this.request<Board | undefined>(token, 'POST', '/boards/sample', { language })) ?? null
    );
  }

  /** Takes the starter template off the board and answers its id, or `null` when the board has none (any more). */
  async takeStarterTemplate(token: string, id: string): Promise<string | null> {
    const taken = await this.request<{ templateId: string } | undefined>(
      token,
      'DELETE',
      backendPath`/boards/${id}/starter-template`,
    );
    return taken?.templateId ?? null;
  }

  /**
   * Renames a board. With `expected`, the backend renames it only while it still has that name and room, and throws
   * `PreconditionFailedException` otherwise.
   */
  renameBoard(
    token: string,
    id: string,
    name: string,
    expected?: Pick<Board, 'name' | 'roomId'>,
  ): Promise<Board> {
    return this.request<Board>(token, 'PATCH', backendPath`/boards/${id}`, { name, expected });
  }

  duplicateBoard(token: string, id: string): Promise<Board> {
    return this.request<Board>(
      token,
      'POST',
      backendPath`/boards/${id}/duplicate`,
      undefined,
      COPY_BOARD_TIMEOUT_MS,
    );
  }

  /** The board's current voting (the open one, else the last closed) as the caller sees it, or `null` when it has none. */
  async getVoting(token: string, boardId: string): Promise<Voting | null> {
    return (
      (await this.request<Voting | undefined>(
        token,
        'GET',
        backendPath`/boards/${boardId}/voting`,
      )) ?? null
    );
  }

  startVoting(token: string, boardId: string, input: StartVotingInput): Promise<Voting> {
    return this.request<Voting>(token, 'POST', backendPath`/boards/${boardId}/votings`, input);
  }

  castVote(token: string, boardId: string, votingId: string, elementId: string): Promise<Voting> {
    return this.request<Voting>(
      token,
      'POST',
      backendPath`/boards/${boardId}/votings/${votingId}/votes`,
      {
        elementId,
      },
    );
  }

  /** Takes back one of the caller's votes on an element; the voting after it, or `null` when they had none there. */
  async retractVote(
    token: string,
    boardId: string,
    votingId: string,
    elementId: string,
  ): Promise<Voting | null> {
    return (
      (await this.request<Voting | undefined>(
        token,
        'DELETE',
        backendPath`/boards/${boardId}/votings/${votingId}/votes/${elementId}`,
      )) ?? null
    );
  }

  closeVoting(token: string, boardId: string, votingId: string): Promise<Voting> {
    return this.request<Voting>(
      token,
      'POST',
      backendPath`/boards/${boardId}/votings/${votingId}/close`,
    );
  }

  /** Removes the board's closed votings; an open one stays. */
  async clearVotings(token: string, boardId: string): Promise<void> {
    await this.request<void>(token, 'DELETE', backendPath`/boards/${boardId}/votings`);
  }

  /** Puts a board in a room, or takes it out of its room (`roomId: null`). */
  moveBoard(token: string, id: string, roomId: string | null): Promise<Board> {
    return this.request<Board>(token, 'PUT', backendPath`/boards/${id}/room`, { roomId });
  }

  /** The invitation links of a board (`scope` `boards`) or room (`rooms`) that still work. */
  listInvitations(token: string, scope: 'boards' | 'rooms', id: string): Promise<Invitation[]> {
    return this.request<Invitation[]>(token, 'GET', backendPath`/${scope}/${id}/invitations`);
  }

  createInvitation(
    token: string,
    scope: 'boards' | 'rooms',
    id: string,
    input: CreateInvitationInput,
  ): Promise<CreatedInvitation> {
    return this.request<CreatedInvitation>(
      token,
      'POST',
      backendPath`/${scope}/${id}/invitations`,
      input,
    );
  }

  revokeInvitation(
    token: string,
    scope: 'boards' | 'rooms',
    id: string,
    invitationId: string,
  ): Promise<void> {
    return this.request<void>(
      token,
      'DELETE',
      backendPath`/${scope}/${id}/invitations/${invitationId}`,
    );
  }

  /** Follows a link as the caller. The link's token is in the path and never in a log: the request line has the route pattern only. */
  acceptInvitation(token: string, invitationToken: string): Promise<AcceptedInvitation> {
    return this.request<AcceptedInvitation>(
      token,
      'POST',
      backendPath`/invitations/${invitationToken}/accept`,
    );
  }

  /**
   * Reserves one account of a link before the person is created at Keycloak (ADR 0035): `404` an unknown link, `410` one that does not
   * work or has made as many accounts as it allows. Nobody is signed in yet, so the call carries no token: the link is the authority.
   */
  async reserveSignUp(invitationToken: string): Promise<void> {
    await this.request<void>(
      undefined,
      'POST',
      backendPath`/invitations/${invitationToken}/sign-ups`,
    );
  }

  /** Gives a reservation back: Keycloak did not create the account. */
  async releaseSignUp(invitationToken: string): Promise<void> {
    await this.request<void>(
      undefined,
      'DELETE',
      backendPath`/invitations/${invitationToken}/sign-ups`,
    );
  }

  listRooms(token: string): Promise<Room[]> {
    return this.request<Room[]>(token, 'GET', '/rooms');
  }

  createRoom(token: string, name: string): Promise<Room> {
    return this.request<Room>(token, 'POST', '/rooms', { name });
  }

  renameRoom(token: string, id: string, name: string): Promise<Room> {
    return this.request<Room>(token, 'PATCH', backendPath`/rooms/${id}`, { name });
  }

  async deleteRoom(token: string, id: string): Promise<void> {
    await this.request<void>(token, 'DELETE', backendPath`/rooms/${id}`);
  }

  listRoomMembers(token: string, roomId: string): Promise<BoardMember[]> {
    return this.request<BoardMember[]>(token, 'GET', backendPath`/rooms/${roomId}/members`);
  }

  addRoomMember(
    token: string,
    roomId: string,
    who: { email?: string; userId?: string },
    role: string,
  ): Promise<BoardMember> {
    return this.request<BoardMember>(token, 'POST', backendPath`/rooms/${roomId}/members`, {
      ...who,
      role,
    });
  }

  changeRoomMemberRole(
    token: string,
    roomId: string,
    userId: string,
    role: string,
  ): Promise<BoardMember> {
    return this.request<BoardMember>(
      token,
      'PATCH',
      backendPath`/rooms/${roomId}/members/${userId}`,
      {
        role,
      },
    );
  }

  async removeRoomMember(token: string, roomId: string, userId: string): Promise<void> {
    await this.request<void>(token, 'DELETE', backendPath`/rooms/${roomId}/members/${userId}`);
  }

  /** The groups whose name contains `query` (at least two characters; the backend answers 400 otherwise). */
  searchGroups(token: string, query: string): Promise<Group[]> {
    return this.request<Group[]>(token, 'GET', `/groups?query=${encodeURIComponent(query)}`);
  }

  /** The groups the caller is in. */
  listMyGroups(token: string): Promise<Group[]> {
    return this.request<Group[]>(token, 'GET', '/me/groups');
  }

  listRoomGroups(token: string, roomId: string): Promise<RoomGroup[]> {
    return this.request<RoomGroup[]>(token, 'GET', backendPath`/rooms/${roomId}/groups`);
  }

  setRoomGroupRole(
    token: string,
    roomId: string,
    groupId: string,
    role: string,
  ): Promise<RoomGroup> {
    return this.request<RoomGroup>(token, 'PUT', backendPath`/rooms/${roomId}/groups/${groupId}`, {
      role,
    });
  }

  async removeRoomGroup(token: string, roomId: string, groupId: string): Promise<void> {
    await this.request<void>(token, 'DELETE', backendPath`/rooms/${roomId}/groups/${groupId}`);
  }

  /** `language` is the one of the built-in templates; the backend answers in English without it. */
  listTemplates(token: string, language?: string): Promise<TemplateSummary[]> {
    return this.request<TemplateSummary[]>(token, 'GET', `/templates${languageQuery(language)}`);
  }

  getTemplate(token: string, id: string, language?: string): Promise<Template> {
    const path = backendPath`/templates/${id}` + languageQuery(language);
    return this.request<Template>(token, 'GET', path);
  }

  createTemplate(
    token: string,
    template: { name?: unknown; description?: unknown; scene?: unknown },
  ): Promise<Template> {
    return this.request<Template>(token, 'POST', '/templates', template);
  }

  async deleteTemplate(token: string, id: string): Promise<void> {
    await this.request<void>(token, 'DELETE', backendPath`/templates/${id}`);
  }

  listMembers(token: string, boardId: string): Promise<BoardMember[]> {
    return this.request<BoardMember[]>(token, 'GET', backendPath`/boards/${boardId}/members`);
  }

  addMember(
    token: string,
    boardId: string,
    who: { email?: string; userId?: string },
    role: string,
  ): Promise<BoardMember> {
    return this.request<BoardMember>(token, 'POST', backendPath`/boards/${boardId}/members`, {
      ...who,
      role,
    });
  }

  /** People whose name or email contains the text (2 to 100 characters, at most 10 answers; the backend decides). */
  searchUsers(token: string, query: string): Promise<DirectoryUser[]> {
    return this.request<DirectoryUser[]>(token, 'GET', `/users?query=${encodeURIComponent(query)}`);
  }

  changeMemberRole(
    token: string,
    boardId: string,
    userId: string,
    role: string,
  ): Promise<BoardMember> {
    return this.request<BoardMember>(
      token,
      'PATCH',
      backendPath`/boards/${boardId}/members/${userId}`,
      {
        role,
      },
    );
  }

  async removeMember(token: string, boardId: string, userId: string): Promise<void> {
    await this.request<void>(token, 'DELETE', backendPath`/boards/${boardId}/members/${userId}`);
  }

  /**
   * The caller's role on a board, or null when they have none: not a member, or no such board (the backend
   * answers 404 for both, so that board ids cannot be probed).
   */
  async getMyRole(token: string, boardId: string): Promise<BoardRole | null> {
    return (await this.getMyMembership(token, boardId))?.role ?? null;
  }

  /** Like {@link getMyRole}, with the caller's user id in the backend; a backend that does not say it leaves it out. */
  async getMyMembership(
    token: string,
    boardId: string,
  ): Promise<{ role: BoardRole; userId?: string } | null> {
    try {
      const { role, userId } = await this.request<{ role: string; userId?: string }>(
        token,
        'GET',
        backendPath`/boards/${boardId}/membership/me`,
      );
      return { role: toBoardRole(role), ...(userId ? { userId } : {}) };
    } catch (error) {
      if (error instanceof NotFoundException) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Streams a file to the backend without holding it: the request body is piped, so the BFF's memory does not grow
   * with the file. `length` is the request's own `Content-Length`; the backend refuses a body over its limit.
   */
  putFile(
    token: string,
    boardId: string,
    fileId: string,
    file: { contentType: string; length: number; body: Readable },
  ): Promise<void> {
    return this.putStream(token, backendPath`/boards/${boardId}/files/${fileId}`, file);
  }

  /** The preview picture of a board (#729), streamed like a file. */
  putThumbnail(
    token: string,
    boardId: string,
    file: { contentType: string; length: number; body: Readable },
  ): Promise<void> {
    return this.putStream(token, backendPath`/boards/${boardId}/thumbnail`, file);
  }

  private async putStream(
    token: string,
    path: string,
    file: { contentType: string; length: number; body: Readable },
  ): Promise<void> {
    const response = await this.fetchBackend(path, {
      method: 'PUT',
      headers: {
        ...this.headers(token),
        'content-type': file.contentType,
        'content-length': String(file.length),
      },
      body: Readable.toWeb(file.body) as ReadableStream,
      duplex: 'half',
      signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
    } as RequestInit);
    if (!response.ok) {
      await this.fail(response);
    }
    await response.body?.cancel();
  }

  /**
   * The preview picture of a board, or `'not-modified'` when the caller's copy (`ifNoneMatch`, the ETag it has) is the current
   * one: the backend answers 304 without reading the picture.
   */
  async getThumbnail(
    token: string,
    boardId: string,
    ifNoneMatch?: string,
  ): Promise<BackendFile | 'not-modified'> {
    const response = await this.fetchBackend(backendPath`/boards/${boardId}/thumbnail`, {
      method: 'GET',
      headers: {
        ...this.headers(token),
        ...(ifNoneMatch === undefined ? {} : { 'if-none-match': ifNoneMatch }),
      },
      signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
    });
    if (response.status === 304) {
      return 'not-modified';
    }
    return this.fileOf(response);
  }

  /** A file of a board; the body is a stream, to be piped to the caller and not read into memory. */
  async getFile(token: string, boardId: string, fileId: string): Promise<BackendFile> {
    const response = await this.fetchBackend(backendPath`/boards/${boardId}/files/${fileId}`, {
      method: 'GET',
      headers: this.headers(token),
      signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
    });
    return this.fileOf(response);
  }

  private async fileOf(response: Response): Promise<BackendFile> {
    if (!response.ok) {
      await this.fail(response);
    }
    const headers: Record<string, string> = {};
    for (const name of FILE_RESPONSE_HEADERS) {
      const value = response.headers.get(name);
      if (value !== null) headers[name] = value;
    }
    return {
      headers,
      stream:
        response.body === null
          ? Readable.from([])
          : Readable.fromWeb(response.body as unknown as NodeReadableStream),
    };
  }

  // The versions of a board (ADR 0032, #846): the backend decides who may list, save, rename and delete.

  listSnapshots(token: string, boardId: string): Promise<BoardSnapshot[]> {
    return this.request<BoardSnapshot[]>(token, 'GET', backendPath`/boards/${boardId}/snapshots`);
  }

  createSnapshot(token: string, boardId: string, name?: string): Promise<BoardSnapshot> {
    return this.request<BoardSnapshot>(
      token,
      'POST',
      backendPath`/boards/${boardId}/snapshots`,
      name === undefined ? {} : { name },
      SAVE_VERSION_TIMEOUT_MS,
    );
  }

  renameSnapshot(
    token: string,
    boardId: string,
    snapshotId: string,
    name: string,
  ): Promise<BoardSnapshot> {
    return this.request<BoardSnapshot>(
      token,
      'PATCH',
      backendPath`/boards/${boardId}/snapshots/${snapshotId}`,
      {
        name,
      },
    );
  }

  /** Restores a version onto the board (owners): the backend keeps the current state first, then the realtime service applies it. */
  restoreSnapshot(
    token: string,
    boardId: string,
    snapshotId: string,
  ): Promise<RestoreSnapshotResult> {
    return this.request<RestoreSnapshotResult>(
      token,
      'POST',
      backendPath`/boards/${boardId}/snapshots/${snapshotId}/restore`,
      undefined,
      LIVE_BOARD_TIMEOUT_MS,
    );
  }

  /**
   * Writes elements of a board (the public API, #961): `replace` gives the board exactly these elements (`PUT`), `merge` adds or
   * changes them field by field (`PATCH`). Editors and owners; the realtime service checks the elements and the limits.
   */
  writeBoardElements(
    token: string,
    boardId: string,
    mode: 'replace' | 'merge',
    elements: unknown[],
  ): Promise<ElementsWritten> {
    return this.request<ElementsWritten>(
      token,
      mode === 'replace' ? 'PUT' : 'PATCH',
      backendPath`/boards/${boardId}/elements`,
      { elements },
      LIVE_BOARD_TIMEOUT_MS,
    );
  }

  /** "Open as new board": a new board of the caller with the state of the version. */
  openSnapshotAsNewBoard(token: string, boardId: string, snapshotId: string): Promise<Board> {
    return this.request<Board>(
      token,
      'POST',
      backendPath`/boards/${boardId}/snapshots/${snapshotId}/copy`,
      undefined,
      COPY_BOARD_TIMEOUT_MS,
    );
  }

  async deleteSnapshot(token: string, boardId: string, snapshotId: string): Promise<void> {
    await this.request<void>(
      token,
      'DELETE',
      backendPath`/boards/${boardId}/snapshots/${snapshotId}`,
    );
  }

  /** The Yjs state of a version, for the preview picture; a stream to pipe on. */
  async getSnapshotDocument(
    token: string,
    boardId: string,
    snapshotId: string,
  ): Promise<BackendFile> {
    const response = await this.fetchBackend(
      backendPath`/boards/${boardId}/snapshots/${snapshotId}/document`,
      { method: 'GET', headers: this.headers(token), signal: AbortSignal.timeout(FILE_TIMEOUT_MS) },
    );
    return this.fileOf(response);
  }

  /**
   * The stored Yjs state of a board the caller may read (the public API's elements, ADR 0033), or `null` when the board was never
   * saved (`204`). A board the caller cannot see is a 404, like every board route.
   */
  async getBoardDocument(token: string, boardId: string): Promise<Uint8Array | null> {
    const response = await this.fetchBackend(backendPath`/boards/${boardId}/document`, {
      method: 'GET',
      headers: this.headers(token),
      signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
    });
    if (response.status === 204) return null;
    if (!response.ok) return this.fail(response);
    return new Uint8Array(await answered(response.arrayBuffer()));
  }

  /** The Yjs state of a version (ADR 0032), read whole: the public API decodes it. */
  async readSnapshotDocument(
    token: string,
    boardId: string,
    snapshotId: string,
  ): Promise<Uint8Array> {
    const response = await this.fetchBackend(
      backendPath`/boards/${boardId}/snapshots/${snapshotId}/document`,
      { method: 'GET', headers: this.headers(token), signal: AbortSignal.timeout(FILE_TIMEOUT_MS) },
    );
    if (!response.ok) return this.fail(response);
    return new Uint8Array(await answered(response.arrayBuffer()));
  }

  async deleteBoard(token: string, id: string): Promise<void> {
    await this.request<void>(
      token,
      'DELETE',
      backendPath`/boards/${id}`,
      undefined,
      DELETE_BOARD_TIMEOUT_MS,
    );
  }

  // The administration area (ADR 0027, #656): one method per call, with a fixed path. The only variable parts are ids that passed
  // the UUID check in the controller (and are encoded anyway) and a query string made from numbers and one short text.

  adminStats(token: string): Promise<unknown> {
    return this.request<unknown>(token, 'GET', '/admin/stats');
  }

  adminListUsers(token: string, list: AdminList): Promise<unknown> {
    return this.request<unknown>(token, 'GET', `/admin/users${adminQuery(list)}`);
  }

  /** Every personal access token of the instance (#851): names, owners and dates, never a secret. */
  adminListAccessTokens(token: string, list: AdminList): Promise<unknown> {
    return this.request<unknown>(token, 'GET', `/admin/access-tokens${adminQuery(list)}`);
  }

  async adminRevokeAccessToken(token: string, id: string): Promise<void> {
    await this.request<void>(token, 'DELETE', backendPath`/admin/access-tokens/${id}`);
  }

  /** The caller's personal access tokens that are not revoked (#851). */
  listAccessTokens(token: string): Promise<AccessTokenSummary[]> {
    return this.request<AccessTokenSummary[]>(token, 'GET', '/access-tokens');
  }

  /** Makes a personal access token: the one answer that carries the secret. The backend checks name, scopes and expiry (400). */
  createAccessToken(token: string, input: CreateAccessTokenInput): Promise<CreatedAccessToken> {
    return this.request<CreatedAccessToken>(token, 'POST', '/access-tokens', input);
  }

  async revokeAccessToken(token: string, id: string): Promise<void> {
    await this.request<void>(token, 'DELETE', backendPath`/access-tokens/${id}`);
  }

  adminGetUser(token: string, id: string): Promise<unknown> {
    return this.request<unknown>(token, 'GET', backendPath`/admin/users/${id}`);
  }

  /** Deactivates a person (#668); the answer is their detail. */
  adminDeactivateUser(token: string, id: string): Promise<unknown> {
    return this.request<unknown>(token, 'POST', backendPath`/admin/users/${id}/deactivate`);
  }

  adminReactivateUser(token: string, id: string): Promise<unknown> {
    return this.request<unknown>(token, 'POST', backendPath`/admin/users/${id}/reactivate`);
  }

  /** Hands what a deactivated person owned over to another person (#668); the answer says how many boards and rooms moved. */
  adminTransferOwnership(token: string, fromUserId: string, toUserId: string): Promise<unknown> {
    return this.request<unknown>(token, 'POST', '/admin/boards/transfer', { fromUserId, toUserId });
  }

  adminListGroups(token: string, list: AdminList): Promise<unknown> {
    return this.request<unknown>(token, 'GET', `/admin/groups${adminQuery(list)}`);
  }

  adminCreateGroup(token: string, name: string): Promise<unknown> {
    return this.request<unknown>(token, 'POST', '/admin/groups', { name });
  }

  /** `externalId: null` unlinks the group, a string links it; a key that is left out is not sent. */
  adminPatchGroup(token: string, id: string, patch: AdminGroupPatch): Promise<unknown> {
    return this.request<unknown>(token, 'PATCH', backendPath`/admin/groups/${id}`, patch);
  }

  async adminDeleteGroup(token: string, id: string): Promise<void> {
    await this.request<void>(token, 'DELETE', backendPath`/admin/groups/${id}`);
  }

  adminListGroupMembers(token: string, id: string, list: AdminList): Promise<unknown> {
    return this.request<unknown>(
      token,
      'GET',
      backendPath`/admin/groups/${id}/members` + adminQuery(list),
    );
  }

  adminListGroupPending(token: string, id: string, list: AdminList): Promise<unknown> {
    return this.request<unknown>(
      token,
      'GET',
      backendPath`/admin/groups/${id}/pending` + adminQuery(list),
    );
  }

  adminGraphStatus(token: string): Promise<unknown> {
    return this.request<unknown>(token, 'GET', '/admin/graph');
  }

  async adminAddGroupMember(token: string, id: string, userId: string): Promise<void> {
    await this.request<void>(token, 'PUT', backendPath`/admin/groups/${id}/members/${userId}`);
  }

  async adminRemoveGroupMember(token: string, id: string, userId: string): Promise<void> {
    await this.request<void>(token, 'DELETE', backendPath`/admin/groups/${id}/members/${userId}`);
  }

  adminListRooms(token: string, list: AdminList): Promise<unknown> {
    return this.request<unknown>(token, 'GET', `/admin/rooms${adminQuery(list)}`);
  }

  /** The audit log of the instance (#669): filters checked by the controller, the path fixed. */
  adminListAudit(token: string, filter: AuditFilter): Promise<unknown> {
    const params = new URLSearchParams();
    if (filter.subject !== undefined) params.append('subject', filter.subject);
    if (filter.actor !== undefined) params.append('actor', filter.actor);
    if (filter.from !== undefined) params.append('from', filter.from);
    if (filter.to !== undefined) params.append('to', filter.to);
    if (filter.page !== undefined) params.append('page', String(filter.page));
    if (filter.pageSize !== undefined) params.append('pageSize', String(filter.pageSize));
    const text = params.toString();
    return this.request<unknown>(token, 'GET', `/admin/audit${text === '' ? '' : `?${text}`}`);
  }

  /** The last entries of the audit log about a board, for its owners (#669). */
  boardHistory(token: string, id: string): Promise<unknown> {
    return this.request<unknown>(token, 'GET', backendPath`/boards/${id}/history`);
  }

  /** The last entries of the audit log about a room, for its owners (#669). */
  roomHistory(token: string, id: string): Promise<unknown> {
    return this.request<unknown>(token, 'GET', backendPath`/rooms/${id}/history`);
  }

  // Webhooks (ADR 0033, #853): a board's under `/boards/{id}/webhooks` (its owners), the instance-wide ones under `/admin/webhooks`
  // (administrators). `boardId` null is the admin's; every id passed the UUID check of the controller and is encoded anyway.

  listWebhooks(token: string, boardId: string | null): Promise<Webhook[]> {
    return this.request<Webhook[]>(token, 'GET', webhookPath(boardId));
  }

  /** Registers a webhook: the one answer that carries its secret. */
  createWebhook(
    token: string,
    boardId: string | null,
    input: WebhookInput,
  ): Promise<CreatedWebhook> {
    return this.request<CreatedWebhook>(token, 'POST', webhookPath(boardId), input);
  }

  getWebhook(token: string, boardId: string | null, id: string): Promise<Webhook> {
    return this.request<Webhook>(token, 'GET', webhookPath(boardId, id));
  }

  updateWebhook(
    token: string,
    boardId: string | null,
    id: string,
    patch: WebhookPatch,
  ): Promise<Webhook> {
    return this.request<Webhook>(token, 'PATCH', webhookPath(boardId, id), patch);
  }

  async deleteWebhook(token: string, boardId: string | null, id: string): Promise<void> {
    await this.request<void>(token, 'DELETE', webhookPath(boardId, id));
  }

  /** "Send test event": a `webhook.test` delivery for this endpoint, sent by the backend's worker. */
  testWebhook(token: string, boardId: string | null, id: string): Promise<WebhookDelivery> {
    return this.request<WebhookDelivery>(token, 'POST', `${webhookPath(boardId, id)}/test`);
  }

  /** The last 50 deliveries of an endpoint, newest first. */
  listWebhookDeliveries(
    token: string,
    boardId: string | null,
    id: string,
  ): Promise<WebhookDelivery[]> {
    return this.request<WebhookDelivery[]>(token, 'GET', `${webhookPath(boardId, id)}/deliveries`);
  }

  /** "Send again": the same event once more, as a new delivery. */
  redeliverWebhook(
    token: string,
    boardId: string | null,
    id: string,
    deliveryId: string,
  ): Promise<WebhookDelivery> {
    return this.request<WebhookDelivery>(
      token,
      'POST',
      webhookPath(boardId, id) + backendPath`/deliveries/${deliveryId}/redeliver`,
    );
  }

  /** The headers of every call: the caller's token and the id of the request being handled, so the backend's lines carry it (ADR 0025). */
  private headers(token: string | undefined): Record<string, string> {
    const requestId = currentRequestId();
    return {
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      ...(requestId === undefined ? {} : { [REQUEST_ID_HEADER]: requestId }),
    };
  }

  private async fetchBackend(path: string, init: RequestInit): Promise<Response> {
    const base = new URL(this.baseUrl);
    const url = resolveBackendUrl(base, path);
    // The guard CodeQL reads as a sanitizer for js/request-forgery (#898): never another origin.
    if (url.origin !== base.origin) {
      throw new BadRequestException('The request does not name a valid resource.');
    }
    try {
      return await fetch(url, init);
    } catch (error) {
      if (isTimeout(error)) throw timedOut();
      throw new BadGatewayException('The business backend is not reachable.');
    }
  }

  /** `token` is the caller's access token; `undefined` only for the calls of a sign-up, which nobody has a token for yet. */
  private async request<T>(
    token: string | undefined,
    method: string,
    path: string,
    body?: unknown,
    timeoutMs = TIMEOUT_MS,
  ): Promise<T> {
    const response = await this.fetchBackend(path, {
      method,
      headers: {
        ...this.headers(token),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.ok) {
      return (response.status === 204 ? undefined : await answered(response.json())) as T;
    }
    return this.fail(response);
  }

  /** The HTTP error the BFF answers with for a failed call of the backend. */
  private async fail(response: Response): Promise<never> {
    if (response.status === 401) {
      throw new UnauthorizedException();
    }
    if (response.status === 403) {
      // A deactivated person's 403 says why (#668), so that the shell can show a page for it instead of an error.
      const code = await problemCode(response);
      throw code === ACCOUNT_DEACTIVATED
        ? new ForbiddenException({
            statusCode: 403,
            error: 'Forbidden',
            message: 'This account has been deactivated.',
            code,
          })
        : new ForbiddenException();
    }
    if (response.status === 404) {
      // A board or room that is not visible has no body; the member and room APIs say why (an unknown email, not a member, no such room).
      throw new NotFoundException(await problemDetail(response));
    }
    if (response.status === 409) {
      throw new ConflictException(await problemDetail(response));
    }
    if (response.status === 410) {
      // An invitation link that expired, was revoked or is used up (#734).
      throw new GoneException(await problemDetail(response));
    }
    if (response.status === 412) {
      // The board is not in the state the caller's rename expected.
      throw new PreconditionFailedException(await problemDetail(response));
    }
    if (response.status === 413) {
      throw new PayloadTooLargeException(await problemDetail(response));
    }
    if (response.status === 422) {
      // A write over a limit of the board (#961): the reason is the backend's.
      throw new UnprocessableEntityException(await problemDetail(response));
    }
    if (response.status === 415) {
      throw new UnsupportedMediaTypeException();
    }
    if (response.status === 503) {
      // The object store of the versions is down (ADR 0032): say so instead of "bad gateway".
      throw new ServiceUnavailableException(await problemDetail(response));
    }
    if (response.status === 400) {
      throw new BadRequestException(await validationMessage(response));
    }
    throw new BadGatewayException(`The business backend answered ${response.status}.`);
  }
}

/** Whether a call failed because its `AbortSignal.timeout` ran out, and not because no connection could be made. */
function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError';
}

/** The answer to a call that ran out of time: the backend may still finish the work, so it is not said to have failed. */
function timedOut(): GatewayTimeoutException {
  return new GatewayTimeoutException(
    'The business backend did not answer in time, so the outcome is not known.',
  );
}

/** The body of an answer: the time limit of the call still runs while it is read. */
async function answered<T>(body: Promise<T>): Promise<T> {
  try {
    return await body;
  } catch (error) {
    if (isTimeout(error)) throw timedOut();
    throw error;
  }
}

/** The backend names roles `Owner`, `Editor`, `Viewer`; the token carries them lower-case. An unknown one is an error, never a default. */
function toBoardRole(role: string): BoardRole {
  const lower = role.toLowerCase();
  if (lower === 'owner' || lower === 'editor' || lower === 'viewer') {
    return lower;
  }
  throw new BadGatewayException(`The business backend answered an unknown role "${role}".`);
}

/** The `detail` of an ASP.NET problem-details body, or `undefined` when there is none. */
/** The code an account that was deactivated gets with its 403 (the business backend's `account-deactivated`). */
export const ACCOUNT_DEACTIVATED = 'account-deactivated';

async function problemCode(response: Response): Promise<string | undefined> {
  try {
    const problem = (await response.json()) as { code?: unknown };
    return typeof problem.code === 'string' ? problem.code : undefined;
  } catch {
    return undefined;
  }
}

async function problemDetail(response: Response): Promise<string | undefined> {
  try {
    const problem = (await response.json()) as { detail?: unknown };
    return typeof problem.detail === 'string' ? problem.detail : undefined;
  } catch {
    return undefined;
  }
}

/** The messages of an ASP.NET problem-details body, or a generic text if it has none. */
async function validationMessage(response: Response): Promise<string> {
  try {
    const problem = (await response.json()) as {
      errors?: Record<string, string[]>;
      title?: string;
    };
    const messages = Object.values(problem.errors ?? {}).flat();
    return messages.length > 0 ? messages.join(' ') : (problem.title ?? 'Invalid request.');
  } catch {
    return 'Invalid request.';
  }
}

/** What a write of elements changed (#961). */
export interface ElementsWritten {
  changed: number;
  deleted: number;
}

/** A personal access token in its owner's list (#851): never the secret. */
export interface AccessTokenSummary {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
}

/** The answer to making a token: the one time `token`, the secret, is shown. */
export interface CreatedAccessToken extends AccessTokenSummary {
  token: string;
}

/** What the caller sends to make a token; the rules (1 to 100 characters, known scopes, 1 to 365 days) belong to the backend. */
export interface CreateAccessTokenInput {
  name: string;
  scopes: string[];
  expiresInDays: number;
}

/** What a list of the administration area is asked for: a search text and a page, all checked by the controller. */
export interface AdminList {
  /** Users only: `person` or `integration` (#851). */
  kind?: 'person' | 'integration';
  query?: string;
  page?: number;
  pageSize?: number;
}

/** What the audit log is asked for (#669): ids and dates that passed the controller's checks, and a page. */
export interface AuditFilter {
  subject?: string;
  actor?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

/** The change of a group (`PATCH /admin/groups/:id`): either key may be left out. */
export interface AdminGroupPatch {
  name?: string;
  externalId?: string | null;
}

/**
 * A backend path from a template whose every interpolated value is encoded as one path segment, so that an id
 * with `/`, `?`, `#` or `%` in it cannot reach another route (#898). A query string is appended after it.
 */
function backendPath(parts: TemplateStringsArray, ...values: Array<string | number>): string {
  return parts.reduce(
    (path, part, index) =>
      index < values.length ? path + part + encodeURIComponent(values[index]) : path + part,
    '',
  );
}

/**
 * The URL of a backend path under the base URL, its base path kept. Throws before any request when the result
 * would leave the base URL's origin or not be exactly that path (an id of `.` or `..` makes the URL parser drop
 * segments), so that nothing a caller sends can steer the call elsewhere (#898).
 */
function resolveBackendUrl(base: URL, path: string): URL {
  const basePath = base.pathname.replace(/\/+$/, '');
  const url = new URL(basePath + path, base.origin);
  if (
    !path.startsWith('/') ||
    url.origin !== base.origin ||
    url.pathname !== basePath + path.split('?', 1)[0]
  ) {
    throw new BadRequestException('The request does not name a valid resource.');
  }
  return url;
}

/** The path of a board's webhooks (or one of them), or of the instance-wide ones for `boardId` null. */
function webhookPath(boardId: string | null, id?: string): string {
  const base = boardId === null ? '/admin/webhooks' : backendPath`/boards/${boardId}/webhooks`;
  return id === undefined ? base : base + backendPath`/${id}`;
}

const languageQuery = (language?: string): string =>
  language === undefined ? '' : `?language=${encodeURIComponent(language)}`;

/** `?query=..&page=..&pageSize=..` from the three allowed values, encoded; empty when none is given. */
function adminQuery(list: AdminList): string {
  const params = new URLSearchParams();
  if (list.kind !== undefined) params.append('kind', list.kind);
  if (list.query !== undefined) params.append('query', list.query);
  if (list.page !== undefined) params.append('page', String(list.page));
  if (list.pageSize !== undefined) params.append('pageSize', String(list.pageSize));
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

/** The events a webhook can subscribe to (ADR 0033, #853); an empty list is all of them. */
export const WEBHOOK_EVENTS = [
  'board.created',
  'board.renamed',
  'board.deleted',
  'board.content.changed',
  'member.added',
  'member.removed',
  'member.role_changed',
  'snapshot.created',
  'comment.created',
  'comment.updated',
  'comment.deleted',
  'comment.resolved',
] as const;

/** A webhook endpoint as its owners see it (#853): never its secret, only the secret's first characters. */
export interface Webhook {
  id: string;
  /** The board whose events it receives, or null for every board (an administrator's). */
  boardId: string | null;
  url: string;
  events: string[];
  enabled: boolean;
  disabledAt: string | null;
  disabledReason: string | null;
  createdAt: string;
  secretPrefix: string;
}

/** The answer to registering a webhook: the one time its `secret` is shown. */
export interface CreatedWebhook extends Webhook {
  secret: string;
}

/** One delivery of a webhook: its event and how it went; never the body or the receiver's answer. */
export interface WebhookDelivery {
  id: string;
  eventId: string;
  eventType: string;
  status: 'pending' | 'succeeded' | 'failed';
  attempts: number;
  responseStatus: number | null;
  durationMs: number | null;
  error: string | null;
  createdAt: string;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
}

/** What a new webhook is: a URL and the events (none: all). The backend checks both (400). */
export interface WebhookInput {
  url: string;
  events: string[];
}

/** A change of a webhook: a key that is left out stays as it is. */
export interface WebhookPatch {
  url?: string;
  events?: string[];
  enabled?: boolean;
}
