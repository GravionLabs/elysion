import type { AuditEntry } from '../../app/audit/audit';
import { MIN_GROUP_QUERY } from '../../app/share/groups-api';
import type { GroupInfo, RoomGroup } from '../../app/share/groups-api';
import { MEMBER_ROLES } from '../../app/share/members-api';
import type { Member, MemberRole, MemberScope } from '../../app/share/members-api';
import { MIN_USER_QUERY } from '../../app/share/users-api';
import type { DirectoryUser } from '../../app/share/users-api';
import type { Language } from '../../app/shared/language';
import { GROUPS, PEOPLE } from '../people';
import type { DemoData, DemoHistoryEntry } from '../store/demo-data';
import type { DemoResponse, Route, RouteCall } from './http';
import { badRequest, created, noContent, notFound, ok, refused } from './http';
import { newId } from './new-id';
import { DEMO_PERSON } from './person';
import { shown } from './shown-board';

/** What is shared: a board or a room. Its rules are the same, with the scope as a value. */
export interface Target {
  scope: MemberScope;
  id: string;
}

/** The limits of the business backend (`UserEndpoints.cs`, `GroupEndpoints.cs`, `HistoryEndpoints.cs`). */
const MAX_USER_QUERY = 100;
const MAX_USERS = 10;
const MAX_GROUPS = 20;
export const HISTORY_ENTRIES = 20;

const ROLE_MESSAGE = 'The role must be Owner, Editor or Viewer.';

/** The demo person, who is the creator and owner of every board and room and is stored in no member list. */
const CREATOR: Member = {
  userId: DEMO_PERSON.id,
  displayName: DEMO_PERSON.name,
  email: DEMO_PERSON.email ?? null,
  role: 'Owner',
};

const EVERYBODY = [
  { id: CREATOR.userId, displayName: CREATOR.displayName, email: CREATOR.email ?? '' },
  ...PEOPLE,
];

const nameOf = (userId: string) => EVERYBODY.find(({ id }) => id === userId)?.displayName ?? '';

const isTarget = (target: Target, other: { scope: MemberScope; targetId: string }) =>
  other.scope === target.scope && other.targetId === target.id;

/** The board or room with its name as shown, or `null` when there is none with this id. */
export function findTarget(
  data: DemoData,
  scope: MemberScope,
  id: string,
  language: Language,
): (Target & { name: string }) | null {
  const wanted = id.toLowerCase();
  if (scope === 'room') {
    const room = data.rooms.find((candidate) => candidate.id === wanted);
    return room ? { scope, id: room.id, name: room.name } : null;
  }
  const board = data.boards.find((candidate) => candidate.id === wanted);
  return board ? { scope, id: board.id, name: shown(board, language).name } : null;
}

/** A line of the history of a board or a room. */
export function record(
  data: DemoData,
  target: Target,
  action: string,
  details: Record<string, unknown>,
  now: Date,
  actorId: string = CREATOR.userId,
): void {
  data.history.push({
    id: newId(),
    at: now.toISOString(),
    action,
    scope: target.scope,
    targetId: target.id,
    actorId,
    details,
  });
}

/** Everything that was shared of a board or room that is gone. */
export function forget(data: DemoData, target: Target): void {
  data.members = data.members.filter((entry) => !isTarget(target, entry));
  data.invitations = data.invitations.filter((entry) => !isTarget(target, entry));
  data.history = data.history.filter((entry) => !isTarget(target, entry));
  if (target.scope === 'room') {
    data.roomGroups = data.roomGroups.filter(({ roomId }) => roomId !== target.id);
  }
}

/** The role of a request by its name, in any case, or `null`. */
function parseRole(value: unknown): MemberRole | null {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return MEMBER_ROLES.find((role) => role.toLowerCase() === text) ?? null;
}

const member = (userId: string, role: MemberRole): Member => {
  const email = EVERYBODY.find(({ id }) => id === userId)?.email ?? null;
  return { userId, displayName: nameOf(userId), email, role };
};

/** The creator first, then the others in the order they were added. */
export function listMembers(data: DemoData, target: Target): Member[] {
  return [
    CREATOR,
    ...data.members
      .filter((entry) => isTarget(target, entry))
      .map(({ userId, role }) => member(userId, role)),
  ];
}

export const isMember = (data: DemoData, target: Target, userId: string): boolean =>
  listMembers(data, target).some((entry) => entry.userId === userId);

/** Gives somebody who is not a member yet a role. The history is the caller's to write. */
export function join(data: DemoData, target: Target, userId: string, role: MemberRole): Member {
  data.members.push({ scope: target.scope, targetId: target.id, userId, role });
  return member(userId, role);
}

export function addMember(data: DemoData, target: Target, body: unknown, now: Date): DemoResponse {
  const { email, userId, role: wanted } = (body ?? {}) as Record<string, unknown>;
  if (email === undefined && userId === undefined) {
    return badRequest('A member needs an email or a userId.');
  }
  const address = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const id = typeof userId === 'string' ? userId.toLowerCase() : '';
  if ((address !== '') === (id !== '')) return badRequest('Give either an email or a userId.');
  const role = parseRole(wanted);
  if (!role) return badRequest(ROLE_MESSAGE);
  const person = EVERYBODY.find((candidate) =>
    id ? candidate.id === id : candidate.email.toLowerCase() === address,
  );
  if (!person) {
    return refused(
      404,
      id
        ? 'There is no such user.'
        : 'No user with this email has logged in to Elysion yet. They have to log in once before they can be added.',
    );
  }
  if (isMember(data, target, person.id)) {
    return refused(
      409,
      `This user is a member of the ${target.scope} already; change their role instead.`,
    );
  }
  const added = join(data, target, person.id, role);
  record(data, target, 'member.added', { userId: person.id, role }, now);
  return created(added);
}

/** Why the membership of somebody cannot be changed or taken away, or the stored membership. */
function changeable(data: DemoData, target: Target, userId: string) {
  if (userId === CREATOR.userId) {
    return {
      refused: refused(
        409,
        `The creator of a ${target.scope} stays its owner: their role cannot be changed or removed.`,
      ),
    };
  }
  const entry = data.members.find(
    (candidate) => isTarget(target, candidate) && candidate.userId === userId,
  );
  return entry
    ? { entry }
    : { refused: refused(404, `This user is not a member of the ${target.scope}.`) };
}

export function changeRole(
  data: DemoData,
  target: Target,
  userId: string,
  body: unknown,
  now: Date,
): DemoResponse {
  const role = parseRole((body as { role?: unknown } | null | undefined)?.role);
  if (!role) return badRequest(ROLE_MESSAGE);
  const found = changeable(data, target, userId.toLowerCase());
  if (!found.entry) return found.refused;
  const { entry } = found;
  record(
    data,
    target,
    'member.role_changed',
    { userId: entry.userId, from: entry.role, to: role },
    now,
  );
  entry.role = role;
  return ok(member(entry.userId, role));
}

export function removeMember(
  data: DemoData,
  target: Target,
  userId: string,
  now: Date,
): DemoResponse {
  const found = changeable(data, target, userId.toLowerCase());
  if (!found.entry) return found.refused;
  const { entry } = found;
  data.members.splice(data.members.indexOf(entry), 1);
  record(data, target, 'member.removed', { userId: entry.userId, role: entry.role }, now);
  return noContent();
}

/** Newest first; of two entries of the same moment the later one first. */
export function history(data: DemoData, target: Target & { name: string }): AuditEntry[] {
  const person = (id: string) => ({ id, displayName: nameOf(id) });
  const dto = ({ id, at, action, actorId, details }: DemoHistoryEntry): AuditEntry => ({
    id,
    at,
    action,
    subjectType: target.scope,
    subjectId: target.id,
    subjectName: target.name,
    actor: person(actorId),
    target: typeof details['userId'] === 'string' ? person(details['userId']) : null,
    details,
    requestId: null,
  });
  return data.history
    .filter((entry) => isTarget(target, entry))
    .reverse()
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, HISTORY_ENTRIES)
    .map(dto);
}

export function searchPeople(query: string): DemoResponse {
  const needle = query.trim().toLowerCase();
  if (needle.length < MIN_USER_QUERY || needle.length > MAX_USER_QUERY) {
    return badRequest(
      `Type ${MIN_USER_QUERY} to ${MAX_USER_QUERY} characters of the name or the email.`,
    );
  }
  const starts = (text: string) => text.toLowerCase().startsWith(needle);
  const rank = ({ displayName, email }: { displayName: string; email: string }) =>
    starts(displayName) || starts(email) ? 0 : 1;
  const found: DirectoryUser[] = PEOPLE.filter(
    ({ displayName, email }) =>
      displayName.toLowerCase().includes(needle) || email.toLowerCase().includes(needle),
  )
    .sort((a, b) => rank(a) - rank(b) || a.displayName.localeCompare(b.displayName))
    .slice(0, MAX_USERS)
    .map((person) => ({ ...person, isIntegration: false }));
  return ok(found);
}

export function searchGroups(query: string): DemoResponse {
  const needle = query.trim().toLowerCase();
  if (needle.length < MIN_GROUP_QUERY) {
    return badRequest(`Type at least ${MIN_GROUP_QUERY} characters of the group's name.`);
  }
  const found: GroupInfo[] = GROUPS.filter(({ name }) => name.toLowerCase().includes(needle))
    .slice(0, MAX_GROUPS)
    .map((group) => ({ ...group, source: 'Local' }));
  return ok(found);
}

const groupName = (groupId: string) => GROUPS.find(({ id }) => id === groupId)?.name;

export function listRoomGroups(data: DemoData, room: Target): RoomGroup[] {
  return data.roomGroups
    .filter(({ roomId }) => roomId === room.id)
    .map(({ groupId, role }) => ({ groupId, name: groupName(groupId) ?? '', role }));
}

export function setGroupRole(
  data: DemoData,
  room: Target,
  groupId: string,
  body: unknown,
  now: Date,
): DemoResponse {
  const role = parseRole((body as { role?: unknown } | null | undefined)?.role);
  if (!role) return badRequest(ROLE_MESSAGE);
  const id = groupId.toLowerCase();
  const name = groupName(id);
  if (name === undefined) return refused(404, 'There is no such group.');
  const entry = data.roomGroups.find((group) => group.roomId === room.id && group.groupId === id);
  if (entry) entry.role = role;
  else data.roomGroups.push({ roomId: room.id, groupId: id, role });
  record(data, room, 'room.group_role_set', { groupId: id, groupName: name, role }, now);
  return ok({ groupId: id, name, role } satisfies RoomGroup);
}

export function removeGroup(
  data: DemoData,
  room: Target,
  groupId: string,
  now: Date,
): DemoResponse {
  const id = groupId.toLowerCase();
  const at = data.roomGroups.findIndex((group) => group.roomId === room.id && group.groupId === id);
  if (at < 0) return refused(404, 'This group has no role in the room.');
  data.roomGroups.splice(at, 1);
  record(data, room, 'room.group_role_removed', { groupId: id }, now);
  return noContent();
}

/** Answers with what `work` makes of the board or room in the address, or 404 when there is none: one transaction. */
export function withTarget(
  { params, store, language }: RouteCall,
  scope: MemberScope,
  mode: 'read' | 'write',
  work: (data: DemoData, target: Target & { name: string }) => DemoResponse,
): Promise<DemoResponse> {
  return store.transaction(mode, (data) => {
    const target = findTarget(data, scope, params['id'], language);
    return target ? work(data, target) : notFound();
  });
}

function memberRoutes(scope: MemberScope): Route[] {
  const base = `/api/${scope}s/:id`;
  return [
    {
      method: 'GET',
      path: `${base}/members`,
      answer: (call) =>
        withTarget(call, scope, 'read', (data, target) => ok(listMembers(data, target))),
    },
    {
      method: 'POST',
      path: `${base}/members`,
      answer: (call) =>
        withTarget(call, scope, 'write', (data, target) =>
          addMember(data, target, call.body, call.now),
        ),
    },
    {
      method: 'PATCH',
      path: `${base}/members/:userId`,
      answer: (call) =>
        withTarget(call, scope, 'write', (data, target) =>
          changeRole(data, target, call.params['userId'], call.body, call.now),
        ),
    },
    {
      method: 'DELETE',
      path: `${base}/members/:userId`,
      answer: (call) =>
        withTarget(call, scope, 'write', (data, target) =>
          removeMember(data, target, call.params['userId'], call.now),
        ),
    },
    {
      method: 'GET',
      path: `${base}/history`,
      answer: (call) =>
        withTarget(call, scope, 'read', (data, target) => ok(history(data, target))),
    },
  ];
}

export const sharingRoutes: Route[] = [
  ...memberRoutes('board'),
  ...memberRoutes('room'),
  {
    method: 'GET',
    path: '/api/rooms/:id/groups',
    answer: (call) =>
      withTarget(call, 'room', 'read', (data, room) => ok(listRoomGroups(data, room))),
  },
  {
    method: 'PUT',
    path: '/api/rooms/:id/groups/:groupId',
    answer: (call) =>
      withTarget(call, 'room', 'write', (data, room) =>
        setGroupRole(data, room, call.params['groupId'], call.body, call.now),
      ),
  },
  {
    method: 'DELETE',
    path: '/api/rooms/:id/groups/:groupId',
    answer: (call) =>
      withTarget(call, 'room', 'write', (data, room) =>
        removeGroup(data, room, call.params['groupId'], call.now),
      ),
  },
  {
    method: 'GET',
    path: '/api/users',
    answer: ({ query }) => searchPeople(query.get('query') ?? ''),
  },
  {
    method: 'GET',
    path: '/api/groups',
    answer: ({ query }) => searchGroups(query.get('query') ?? ''),
  },
];
