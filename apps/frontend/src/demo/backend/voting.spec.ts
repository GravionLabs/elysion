import type { BoardInfo } from '../../app/board/board-api';
import type { BoardVoting } from '../../app/board/canvas-element';
import { MemoryStore } from '../store/memory-store';
import { handle } from './handle';
import { DEMO_PERSON } from './person';
import { firstVisit } from './seed';
import { testServices } from './testing';

const NOW = new Date('2027-01-02T11:00:00.000Z');
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
const ME = { id: DEMO_PERSON.id, name: 'Alex Example' };

describe('votings in the demo backend', () => {
  let store: MemoryStore;
  let board: string;
  let other: string;

  const call = (method: string, path: string, body?: unknown) =>
    handle({ method, path: `/api/boards/${path}`, body }, testServices(store), NOW);
  const start = (body: unknown = { votesPerPerson: 3 }) => call('POST', `${board}/votings`, body);
  const started = async (body?: unknown) => (await start(body)).body as BoardVoting;
  const vote = (id: string, elementId: unknown) =>
    call('POST', `${board}/votings/${id}/votes`, { elementId });
  const retract = (id: string, elementId: string) =>
    call('DELETE', `${board}/votings/${id}/votes/${encodeURIComponent(elementId)}`);
  const close = (id: string) => call('POST', `${board}/votings/${id}/close`, null);
  const clear = () => call('DELETE', `${board}/votings`);
  const current = async (id = board) =>
    (await call('GET', `${id}/voting`)).body as BoardVoting | null;

  beforeEach(async () => {
    store = new MemoryStore(() => firstVisit(NOW));
    const boards = (await handle({ method: 'GET', path: '/api/boards' }, testServices(store)))
      .body as BoardInfo[];
    [board, other] = boards.map(({ id }) => id);
  });

  it('starts one that only its board has', async () => {
    const { status, body } = await start({ name: ' Lunch ', votesPerPerson: 3, named: true });

    expect(status).toBe(201);
    expect(body).toEqual({
      id: expect.any(String) as string,
      name: 'Lunch',
      votesPerPerson: 3,
      named: true,
      status: 'open',
      startedBy: ME,
      startedAt: '2027-01-02T11:00:00.000Z',
      closedAt: null,
      myVotes: 0,
      myElementVotes: {},
      placed: {},
    });
    expect(await current()).toEqual(body);
    expect(await call('GET', `${other}/voting`)).toEqual({ status: 204, body: null });
  });

  it.each([
    ['no votes per person', {}],
    ['0 votes', { votesPerPerson: 0 }],
    ['101 votes', { votesPerPerson: 101 }],
    ['half a vote', { votesPerPerson: 1.5 }],
    ['a name of 81 characters', { votesPerPerson: 1, name: 'x'.repeat(81) }],
    ['elements that are no list', { votesPerPerson: 1, elementIds: 'a' }],
    ['an empty element id', { votesPerPerson: 1, elementIds: [' '] }],
    ['an element id of 129 characters', { votesPerPerson: 1, elementIds: ['x'.repeat(129)] }],
    [
      '501 elements',
      { votesPerPerson: 1, elementIds: Array.from({ length: 501 }, (_, i) => `e${i}`) },
    ],
  ])('refuses one with %s', async (_, body) => {
    expect((await start(body)).status).toBe(400);
    expect(await current()).toBeNull();
  });

  it('takes a name of 80 characters and 1 or 100 votes, and calls one without a name "Voting"', async () => {
    const longest = await started({ name: 'x'.repeat(80), votesPerPerson: 100 });
    expect(longest.name).toHaveLength(80);
    await close(longest.id);

    expect(await started({ name: '  ', votesPerPerson: 1 })).toMatchObject({ name: 'Voting' });
  });

  it('opens one of two that are started together', async () => {
    const answers = await Promise.all([start(), start()]);

    expect(answers.map(({ status }) => status)).toEqual([201, 409]);
  });

  it('counts votes, several on one element too, and takes them back one by one', async () => {
    const { id } = await started();
    await vote(id, 'a/1');
    await vote(id, 'a/1');
    expect((await vote(id, 'b')).body).toMatchObject({
      myVotes: 3,
      myElementVotes: { 'a/1': 2, b: 1 },
      placed: { [ME.id]: 3 },
    });

    expect(await retract(id, 'a/1')).toMatchObject({
      status: 200,
      body: { myVotes: 2, myElementVotes: { 'a/1': 1, b: 1 } },
    });
    expect(await retract(id, 'c')).toEqual({ status: 204, body: null });
    expect(await current()).toMatchObject({ myVotes: 2 });
  });

  it('never stores more votes than allowed, also when two tabs vote together', async () => {
    const { id } = await started({ votesPerPerson: 1 });

    const answers = await Promise.all([vote(id, 'a'), vote(id, 'b')]);

    expect(answers.map(({ status }) => status)).toEqual([200, 409]);
    expect(await current()).toMatchObject({ myElementVotes: { a: 1 }, myVotes: 1 });
  });

  it('takes votes only on the chosen elements', async () => {
    const { id, elementIds } = await started({ votesPerPerson: 2, elementIds: ['a', 'b', 'a'] });
    expect(elementIds).toEqual(['a', 'b']);

    expect((await vote(id, 'c')).status).toBe(409);
    expect((await vote(id, 'b')).status).toBe(200);
  });

  it.each([undefined, '', 7, 'x'.repeat(129)])('refuses a vote for the element %s', async (id) => {
    const voting = await started();

    expect((await vote(voting.id, id)).status).toBe(400);
  });

  it.each([
    [true, { voters: [ME] }],
    [false, {}],
  ])('shows the result when it is closed (named: %s), most votes first', async (named, voters) => {
    const { id } = await started({ votesPerPerson: 4, named });
    for (const element of ['c', 'b', 'a', 'b']) await vote(id, element);

    const { status, body } = await close(id);

    expect(status).toBe(200);
    expect(body).toMatchObject({ status: 'closed', closedAt: '2027-01-02T11:00:00.000Z' });
    expect((body as BoardVoting).result).toEqual([
      { elementId: 'b', count: 2, ...voters },
      { elementId: 'a', count: 1, ...voters },
      { elementId: 'c', count: 1, ...voters },
    ]);
    expect(body).not.toHaveProperty('placed');
    expect(await close(id)).toEqual({ status, body });
  });

  it('changes no vote of a closed one', async () => {
    const { id } = await started();
    await vote(id, 'a');
    await close(id);

    expect((await vote(id, 'a')).status).toBe(409);
    expect((await retract(id, 'a')).status).toBe(409);
    expect(await current()).toMatchObject({ myVotes: 1 });
  });

  it('shows the newest, and clears all the closed ones but not the open one', async () => {
    await close((await started({ name: 'first', votesPerPerson: 1 })).id);
    const second = await started({ name: 'second', votesPerPerson: 1 });

    expect((await clear()).status).toBe(204);
    expect(await current()).toMatchObject({ name: 'second', status: 'open' });

    await close(second.id);
    await clear();
    expect(await current()).toBeNull();
  });

  it('stays with its board: a copy has none, and it goes when the board is deleted', async () => {
    await start();

    const copy = (await call('POST', `${board}/duplicate`)).body as BoardInfo;
    expect(await current(copy.id)).toBeNull();

    await call('DELETE', board);
    expect(await store.transaction('read', ({ votings }) => Object.keys(votings))).toEqual([]);
  });

  it('answers 404 for a voting of another board and for a board that does not exist', async () => {
    const { id } = await started();

    for (const at of [other, UNKNOWN_ID]) {
      expect((await call('POST', `${at}/votings/${id}/votes`, { elementId: 'a' })).status).toBe(
        404,
      );
      expect((await call('DELETE', `${at}/votings/${id}/votes/a`)).status).toBe(404);
      expect((await call('POST', `${at}/votings/${id}/close`)).status).toBe(404);
    }
    expect((await call('GET', `${UNKNOWN_ID}/voting`)).status).toBe(404);
    expect((await call('POST', `${UNKNOWN_ID}/votings`, { votesPerPerson: 1 })).status).toBe(404);
    expect((await call('DELETE', `${UNKNOWN_ID}/votings`)).status).toBe(404);
  });
});
