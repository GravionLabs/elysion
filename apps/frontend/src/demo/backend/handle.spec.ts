import type { BoardInfo } from '../../app/board/board-api';
import { isStoredBoardId } from '../../app/board/board-api';
import { localizeTemplateInfo } from '../../app/board/built-in-templates';
import type { TemplateInfo } from '../../app/board/template-api';
import { MemoryStore } from '../store/memory-store';
import { handle } from './handle';
import { firstVisit } from './seed';

const FIRST_VISIT = new Date('2027-01-02T10:00:00.000Z');
const LATER = new Date('2027-01-02T11:00:00.000Z');
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

describe('demo backend', () => {
  let store: MemoryStore;
  const call = (method: string, path: string, body?: unknown) =>
    handle({ method, path, body }, store, LATER);
  const boards = async () => (await call('GET', '/api/boards')).body as BoardInfo[];
  const named = async (name: string) => (await boards()).find((board) => board.name === name)!;

  beforeEach(() => {
    store = new MemoryStore(() => firstVisit(FIRST_VISIT));
  });

  it('knows the demo person, who administers nothing', async () => {
    expect(await call('GET', '/api/auth/me')).toMatchObject({
      status: 200,
      body: { isAdministrator: false },
    });
  });

  it('starts with four boards of the built-in templates, the welcome board starred', async () => {
    const first = await boards();

    expect(first.map((b) => [b.name, b.isFavorite, b.starterTemplateId])).toEqual([
      ['Welcome to Elysion', true, '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b04'],
      ['Retrospective', false, '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b01'],
      ['Kanban', false, '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b02'],
      ['Brainstorming', false, '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b03'],
    ]);
    expect(new Set(first.map((b) => b.id)).size).toBe(4);
    expect(first.every((b) => isStoredBoardId(b.id) && b.path === `/board/${b.id}`)).toBe(true);
  });

  describe('the name of an example board', () => {
    const inGerman = (method: string, path: string, body?: unknown) =>
      handle({ method, path, body }, store, LATER, 'de');
    const germanBoards = async () => (await inGerman('GET', '/api/boards')).body as BoardInfo[];
    const german = ['Willkommen bei Elysion', 'Retrospektive', 'Kanban', 'Brainstorming'];

    it('is in the language of the call, in the list and alone', async () => {
      const first = await germanBoards();

      expect(first.map((b) => b.name)).toEqual(german);
      expect((await inGerman('GET', `/api/boards/${first[1].id}`)).body).toEqual(first[1]);
      expect((await boards()).map((b) => b.name)[1]).toBe('Retrospective');
      expect(first[1]).not.toHaveProperty('exampleTemplateId');
    });

    it('stays as the visitor renamed it, in both languages', async () => {
      const { id } = await named('Retrospective');

      await inGerman('PATCH', `/api/boards/${id}`, { name: 'Sprint 7' });

      expect((await germanBoards()).map((b) => b.name)[1]).toBe('Sprint 7');
      expect((await boards()).map((b) => b.name)[1]).toBe('Sprint 7');
    });

    it('is kept by a refused rename', async () => {
      const { id } = await named('Retrospective');

      await call('PATCH', `/api/boards/${id}`, { name: ' ' });

      expect((await germanBoards()).map((b) => b.name)).toEqual(german);
    });

    it('goes into a copy as it is shown then', async () => {
      const { id } = await named('Retrospective');

      await inGerman('POST', `/api/boards/${id}/duplicate`);

      expect((await boards()).map((b) => b.name)[0]).toBe('Retrospektive (copy)');
    });
  });

  it('makes no sample board: the welcome board is there already', async () => {
    expect(await call('POST', '/api/boards/sample', { language: 'en' })).toEqual({
      status: 200,
      body: null,
    });
    expect(await boards()).toHaveLength(4);
  });

  it('creates a board with the trimmed name, first in the list', async () => {
    const { status, body } = await call('POST', '/api/boards', { name: '  Plans  ' });

    expect(status).toBe(201);
    expect(body).toMatchObject({
      name: 'Plans',
      createdAt: '2027-01-02T11:00:00.000Z',
      roomId: null,
    });
    expect((await boards())[0]).toEqual(body);
  });

  it('renames a board and keeps the rest of it', async () => {
    const before = await named('Kanban');

    const { status, body } = await call('PATCH', `/api/boards/${before.id}`, { name: ' Sprint ' });

    expect(status).toBe(200);
    expect(body).toEqual({ ...before, name: 'Sprint' });
    expect((await call('GET', `/api/boards/${before.id}`)).body).toEqual(body);
  });

  describe('the name of a board', () => {
    it.each([
      ['empty', ''],
      ['blank', '   '],
      ['longer than 120 characters', 'x'.repeat(121)],
      ['missing', undefined],
      ['not a text', 7],
    ])('is refused when it is %s, and nothing changes', async (_, name) => {
      const before = await boards();

      expect((await call('POST', '/api/boards', { name })).status).toBe(400);
      expect((await call('PATCH', `/api/boards/${before[0].id}`, { name })).status).toBe(400);
      expect(await boards()).toEqual(before);
    });

    it('may have 120 characters, not counting the spaces around it', async () => {
      const { status, body } = await call('POST', '/api/boards', { name: ` ${'x'.repeat(120)} ` });

      expect(status).toBe(201);
      expect((body as BoardInfo).name).toHaveLength(120);
    });
  });

  it('duplicates a board as a new one without the star and the last visit', async () => {
    const source = await named('Welcome to Elysion');
    await call('POST', `/api/boards/${source.id}/open`);

    const { status, body } = await call('POST', `/api/boards/${source.id}/duplicate`);

    const copy = body as BoardInfo;
    expect(status).toBe(201);
    expect(copy).toMatchObject({
      name: 'Welcome to Elysion (copy)',
      path: `/board/${copy.id}`,
      isFavorite: false,
      lastOpenedAt: null,
      starterTemplateId: source.starterTemplateId,
    });
    expect(copy.id).not.toBe(source.id);
    expect(await boards()).toHaveLength(5);
  });

  it('cuts a long name short so that the copy fits 120 characters', async () => {
    const { body } = await call('POST', '/api/boards', {
      name: `${'x'.repeat(112)} ${'y'.repeat(7)}`,
    });

    const copy = await call('POST', `/api/boards/${(body as BoardInfo).id}/duplicate`);

    expect((copy.body as BoardInfo).name).toBe(`${'x'.repeat(112)} (copy)`);
  });

  it('makes the demo person the owner of every board', async () => {
    const { id } = await named('Kanban');

    expect(await call('GET', `/api/boards/${id}/membership/me`)).toMatchObject({
      status: 200,
      body: { boardId: id, role: 'owner' },
    });
  });

  it('stars a board and takes the star away', async () => {
    const { id } = await named('Kanban');

    expect((await call('PUT', `/api/boards/${id}/favorite`)).status).toBe(204);
    expect((await named('Kanban')).isFavorite).toBe(true);
    expect((await call('DELETE', `/api/boards/${id}/favorite`)).status).toBe(204);
    expect((await named('Kanban')).isFavorite).toBe(false);
  });

  it('remembers when a board was opened', async () => {
    const { id } = await named('Kanban');

    expect((await call('POST', `/api/boards/${id}/open`)).status).toBe(204);
    expect((await named('Kanban')).lastOpenedAt).toBe('2027-01-02T11:00:00.000Z');
  });

  it('deletes only the board that was named', async () => {
    const { id } = await named('Kanban');

    expect((await call('DELETE', `/api/boards/${id}`)).status).toBe(204);
    expect((await call('GET', `/api/boards/${id}`)).status).toBe(404);
    expect((await boards()).map((b) => b.name)).toEqual([
      'Welcome to Elysion',
      'Retrospective',
      'Brainstorming',
    ]);
  });

  it.each([
    ['GET', ''],
    ['GET', '/membership/me'],
    ['PATCH', ''],
    ['DELETE', ''],
    ['POST', '/duplicate'],
    ['POST', '/open'],
    ['PUT', '/favorite'],
    ['DELETE', '/favorite'],
  ])('answers 404 to %s …%s of a board that does not exist', async (method, rest) => {
    for (const id of [UNKNOWN_ID, 'default']) {
      expect((await call(method, `/api/boards/${id}${rest}`, { name: 'x' })).status).toBe(404);
    }
  });

  it('has no picture of a board', async () => {
    const { id } = await named('Kanban');

    expect((await call('GET', `/api/boards/${id}/thumbnail`)).status).toBe(404);
  });

  it('has no rooms', async () => {
    expect(await call('GET', '/api/rooms')).toEqual({ status: 200, body: [] });
  });

  it('lists the built-in templates with the ids the app has German texts for', async () => {
    const templates = (await call('GET', '/api/templates')).body as TemplateInfo[];

    expect(templates.map((t) => t.name)).toEqual([
      'Brainstorming',
      'Kanban',
      'Retrospective',
      'Welcome to Elysion',
    ]);
    for (const template of templates) {
      expect(localizeTemplateInfo(template, 'de').description).not.toBe(template.description);
    }
  });

  it('answers a call without a route with 501 and names it on the console', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect((await call('PUT', '/api/boards')).status).toBe(501);
    expect(error).toHaveBeenCalledExactlyOnceWith('demo-backend: no route for PUT /api/boards');
    error.mockRestore();
  });
});
