import type { RoomInfo } from '../../app/board/room-api';
import { MAX_ROOM_NAME_LENGTH } from '../../app/board/room-api';
import type { DemoData, DemoRoom } from '../store/demo-data';
import type { Route, RouteCall } from './http';
import { badRequest, created, noContent, notFound, ok, refused } from './http';
import { newId } from './new-id';
import { forget } from './sharing';
import { shown } from './shown-board';
import { withBoard } from './with-board';

/** How many rooms a person may own (`QuotaOptions.DefaultMaxRooms` of the business backend). */
export const MAX_ROOMS = 100;

/** The demo person is the owner of every room. */
const asOwner = (room: DemoRoom): RoomInfo => ({ ...room, role: 'Owner' });

/** The name of a create or rename as it is stored, or why it is refused (`Room.TryNormalizeName` of the business backend). */
function roomName(body: unknown): { name: string } | { refused: string } {
  const raw = (body as { name?: unknown } | null | undefined)?.name;
  const name = typeof raw === 'string' ? raw.trim() : '';
  return name.length >= 1 && name.length <= MAX_ROOM_NAME_LENGTH
    ? { name }
    : { refused: `The name must be between 1 and ${MAX_ROOM_NAME_LENGTH} characters.` };
}

const findRoom = ({ rooms }: DemoData, id: string) =>
  rooms.find((room) => room.id === id.toLowerCase());

function create({ body, store, now }: RouteCall) {
  const checked = roomName(body);
  if ('refused' in checked) return badRequest(checked.refused);
  const room: DemoRoom = { id: newId(), name: checked.name, createdAt: now.toISOString() };
  return store.transaction('write', ({ rooms }) => {
    if (rooms.length >= MAX_ROOMS) {
      return refused(
        409,
        `You own ${MAX_ROOMS} or more rooms, the most you may keep. Delete one to make another.`,
      );
    }
    rooms.push(room);
    return created(asOwner(room));
  });
}

function rename({ params, body, store }: RouteCall) {
  const checked = roomName(body);
  if ('refused' in checked) return badRequest(checked.refused);
  return store.transaction('write', (data) => {
    const room = findRoom(data, params['id']);
    if (!room) return notFound();
    room.name = checked.name;
    return ok(asOwner(room));
  });
}

/** The room goes, its boards stay and are in no room: in one transaction. */
function remove({ params, store }: RouteCall) {
  return store.transaction('write', (data) => {
    const room = findRoom(data, params['id']);
    if (!room) return notFound();
    for (const board of data.boards) {
      if (board.roomId === room.id) board.roomId = null;
    }
    data.rooms.splice(data.rooms.indexOf(room), 1);
    forget(data, { scope: 'room', id: room.id });
    return noContent();
  });
}

/** Puts a board in a room, or takes it out (`roomId: null`). */
function moveBoard(call: RouteCall) {
  const roomId = (call.body as { roomId?: unknown } | null | undefined)?.roomId;
  if (roomId !== null && typeof roomId !== 'string') {
    return badRequest('Say which room, or null to take the board out of its room.');
  }
  return withBoard(call, 'write', (board, data) => {
    const room = roomId === null ? null : findRoom(data, roomId);
    if (room === undefined) return refused(404, 'The room does not exist.');
    board.roomId = room?.id ?? null;
    return ok(shown(board, call.language));
  });
}

export const roomRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/rooms',
    answer: ({ store }) =>
      store.transaction('read', ({ rooms }) =>
        ok(rooms.sort((a, b) => a.name.localeCompare(b.name)).map(asOwner)),
      ),
  },
  { method: 'POST', path: '/api/rooms', answer: create },
  { method: 'PATCH', path: '/api/rooms/:id', answer: rename },
  { method: 'DELETE', path: '/api/rooms/:id', answer: remove },
  { method: 'PUT', path: '/api/boards/:id/room', answer: moveBoard },
];
