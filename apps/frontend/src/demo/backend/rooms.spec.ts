import type { BoardInfo } from '../../app/board/board-api';
import type { RoomInfo } from '../../app/board/room-api';
import { MemoryStore } from '../store/memory-store';
import { handle } from './handle';
import { MAX_ROOMS } from './rooms';
import { firstVisit } from './seed';
import { testServices } from './testing';

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

describe('demo backend: rooms', () => {
  let store: MemoryStore;
  const call = (method: string, path: string, body?: unknown) =>
    handle({ method, path, body }, testServices(store), new Date('2027-01-02T11:00:00.000Z'));
  const rooms = async () => (await call('GET', '/api/rooms')).body as RoomInfo[];
  const boards = async () => (await call('GET', '/api/boards')).body as BoardInfo[];
  const named = async (name: string) => (await boards()).find((board) => board.name === name)!;
  const inRoom = async (roomId: string | null) =>
    (await boards()).filter((board) => board.roomId === roomId).map((board) => board.name);

  beforeEach(() => {
    store = new MemoryStore(() => firstVisit(new Date('2027-01-02T10:00:00.000Z')));
  });

  it('starts with one room of the demo person with two example boards in it', async () => {
    const [room, ...others] = await rooms();

    expect(others).toEqual([]);
    expect(room).toMatchObject({ name: 'Team Phoenix', role: 'Owner' });
    expect(await inRoom(room.id)).toEqual(['Sailboat retrospective', 'Sprint planning']);
    expect(await inRoom(null)).toEqual(['Welcome to Elysion', 'Story mapping']);
  });

  it('creates a room with the trimmed name and lists the rooms by name', async () => {
    const { status, body } = await call('POST', '/api/rooms', { name: '  Alpha ' });
    await call('POST', '/api/rooms', { name: 'Zulu' });

    expect(status).toBe(201);
    expect(body).toMatchObject({
      name: 'Alpha',
      role: 'Owner',
      createdAt: '2027-01-02T11:00:00.000Z',
    });
    expect((await rooms()).map((room) => room.name)).toEqual(['Alpha', 'Team Phoenix', 'Zulu']);
  });

  it('renames a room', async () => {
    const [{ id }] = await rooms();

    const { status, body } = await call('PATCH', `/api/rooms/${id}`, { name: ' Design ' });

    expect(status).toBe(200);
    expect(body).toMatchObject({ id, name: 'Design' });
    expect((await rooms()).map((room) => room.name)).toEqual(['Design']);
  });

  it.each([
    ['empty', ''],
    ['blank', '   '],
    ['longer than 120 characters', 'x'.repeat(121)],
    ['missing', undefined],
    ['not a text', 7],
  ])('refuses a name that is %s, and nothing changes', async (_, name) => {
    const before = await rooms();

    expect((await call('POST', '/api/rooms', { name })).status).toBe(400);
    expect((await call('PATCH', `/api/rooms/${before[0].id}`, { name })).status).toBe(400);
    expect(await rooms()).toEqual(before);
  });

  it('takes a name of 120 characters', async () => {
    expect((await call('POST', '/api/rooms', { name: 'x'.repeat(120) })).status).toBe(201);
  });

  it('refuses a room over the quota', async () => {
    for (let count = 1; count < MAX_ROOMS; count++) {
      await call('POST', '/api/rooms', { name: `Room ${count}` });
    }

    expect((await call('POST', '/api/rooms', { name: 'One more' })).status).toBe(409);
    expect(await rooms()).toHaveLength(MAX_ROOMS);
  });

  it('deletes a room; its boards stay and are in no room', async () => {
    const [{ id }] = await rooms();

    expect((await call('DELETE', `/api/rooms/${id}`)).status).toBe(204);

    expect(await rooms()).toEqual([]);
    expect(await inRoom(null)).toHaveLength(4);
  });

  it('moves a board into a room, between rooms and out of it', async () => {
    const [first] = await rooms();
    const second = (await call('POST', '/api/rooms', { name: 'Other' })).body as RoomInfo;
    const { id } = await named('Story mapping');
    const move = (roomId: string | null) => call('PUT', `/api/boards/${id}/room`, { roomId });

    expect(await move(first.id)).toMatchObject({ status: 200, body: { roomId: first.id } });
    expect(await inRoom(first.id)).toContain('Story mapping');
    await move(second.id);
    expect(await inRoom(second.id)).toEqual(['Story mapping']);
    expect(await inRoom(first.id)).not.toContain('Story mapping');
    await move(null);
    expect(await inRoom(null)).toContain('Story mapping');
  });

  it('answers a move with the board as the list shows it', async () => {
    const { id } = await named('Sailboat retrospective');

    const { body } = await handle(
      { method: 'PUT', path: `/api/boards/${id}/room`, body: { roomId: null } },
      testServices(store, { language: 'de' }),
    );

    expect(body).toMatchObject({ name: 'Segelboot-Retrospektive', hasThumbnail: true });
    expect(body).not.toHaveProperty('exampleTemplateId');
  });

  it('refuses a move to an unknown room, of an unknown board or without saying where', async () => {
    const before = await boards();
    const path = `/api/boards/${before[0].id}/room`;

    expect((await call('PUT', path, { roomId: UNKNOWN_ID })).status).toBe(404);
    expect((await call('PUT', `/api/boards/${UNKNOWN_ID}/room`, { roomId: null })).status).toBe(
      404,
    );
    expect((await call('PUT', path, {})).status).toBe(400);
    expect(await boards()).toEqual(before);
  });

  it.each(['PATCH', 'DELETE'])('answers 404 to %s of an unknown room', async (method) => {
    expect((await call(method, `/api/rooms/${UNKNOWN_ID}`, { name: 'x' })).status).toBe(404);
  });

  it('brings back the first visit after a reset', async () => {
    await call('POST', '/api/rooms', { name: 'Mine' });

    await store.clear();

    expect((await rooms()).map((room) => room.name)).toEqual(['Team Phoenix']);
  });
});
