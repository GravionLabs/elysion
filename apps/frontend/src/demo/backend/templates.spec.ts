import type { TemplateContent, TemplateInfo } from '../../app/board/template-api';
import { MemoryStore } from '../store/memory-store';
import { handle } from './handle';
import { firstVisit } from './seed';
import { BRAINSTORMING, KANBAN, MAX_TEMPLATES } from './templates';
import { testServices } from './testing';

const SCENE = JSON.stringify({ type: 'excalidraw', elements: [{ id: 'ü' }] });

describe('demo backend: templates', () => {
  let store: MemoryStore;
  const call = (method: string, address: string, body?: unknown) => {
    const [path, query] = address.split('?');
    return handle(
      { method, path, query: new URLSearchParams(query), body },
      testServices(store),
      new Date('2027-01-02T11:00:00.000Z'),
    );
  };
  const list = async () => (await call('GET', '/api/templates')).body as TemplateInfo[];
  const save = (more: Record<string, unknown> = {}) =>
    call('POST', '/api/templates', { name: 'Mine', description: '', scene: SCENE, ...more });

  beforeEach(() => {
    store = new MemoryStore(() => firstVisit(new Date('2027-01-02T10:00:00.000Z')));
  });

  it.each([
    ['', 'Retrospective', 'Welcome to Elysion', 'To do'],
    ['?language=en', 'Retrospective', 'Welcome to Elysion', 'To do'],
    ['?language=fr', 'Retrospective', 'Welcome to Elysion', 'To do'],
    ['?language=de', 'Retrospektive', 'Willkommen bei Elysion', 'Zu erledigen'],
  ])('has the built-in templates in the language of "%s"', async (query, retro, welcome, text) => {
    const all = (await call('GET', `/api/templates${query}`)).body as TemplateInfo[];
    const one = (await call('GET', `/api/templates/${KANBAN.id}${query}`)).body as TemplateContent;

    expect(all.map((t) => t.name)).toEqual(['Brainstorming', 'Kanban', retro, welcome]);
    expect(one.description).toContain(text);
    expect(one.scene).toContain(`"${text}"`);
  });

  it('saves a template, listed after the built-in ones by name, and answers with its scene', async () => {
    await save({ name: 'Zulu' });
    const { status, body } = await save({ name: ' Alpha ', description: ' Weekly ' });
    const saved = body as TemplateContent;

    expect(status).toBe(201);
    expect(saved).toMatchObject({ name: 'Alpha', description: 'Weekly', isBuiltIn: false });
    expect((await list()).slice(4).map((t) => t.name)).toEqual(['Alpha', 'Zulu']);
    expect((await list())[4]).not.toHaveProperty('scene');
    expect((await call('GET', `/api/templates/${saved.id}`)).body).toEqual(saved);
    expect(saved.scene).toBe(SCENE);
  });

  it.each([
    ['a blank name', { name: ' ' }],
    ['a name of 121 characters', { name: 'x'.repeat(121) }],
    ['a description of 501 characters', { description: 'x'.repeat(501) }],
    ['no scene', { scene: undefined }],
    ['a scene that is no JSON', { scene: 'x' }],
    ['a scene of another type', { scene: '{"type":"other","elements":[]}' }],
    ['a scene without elements', { scene: '{"type":"excalidraw"}' }],
    ['a scene that is too long', { scene: SCENE + ' '.repeat(5_000_000) }],
  ])('refuses %s, and saves nothing', async (_, more) => {
    expect((await save(more)).status).toBe(400);
    expect(await list()).toHaveLength(4);
  });

  it('takes a name of 120 and a description of 500 characters', async () => {
    expect((await save({ name: 'x'.repeat(120), description: 'y'.repeat(500) })).status).toBe(201);
  });

  it('refuses more templates than a person may keep', async () => {
    for (let count = 0; count < MAX_TEMPLATES; count++) await save();

    expect((await save()).status).toBe(409);
  });

  it('refuses scenes that are together too large', async () => {
    const large = SCENE + ' '.repeat(4_999_000);
    for (let count = 0; count < 4; count++) expect((await save({ scene: large })).status).toBe(201);

    expect((await save({ scene: large })).status).toBe(409);
  });

  it('deletes an own template', async () => {
    const { id } = (await save()).body as TemplateContent;

    expect((await call('DELETE', `/api/templates/${id}`)).status).toBe(204);
    expect(await list()).toHaveLength(4);
    expect((await call('GET', `/api/templates/${id}`)).status).toBe(404);
    expect(await store.file(`templates/${id}`)).toBeNull();
    expect((await call('DELETE', `/api/templates/${id}`)).status).toBe(404);
  });

  it('does not delete a built-in template', async () => {
    expect((await call('DELETE', `/api/templates/${BRAINSTORMING.id}`)).status).toBe(403);
    expect(await list()).toHaveLength(4);
  });

  it('brings back the first visit after a reset', async () => {
    await save();

    await store.clear();

    expect(await list()).toHaveLength(4);
  });
});
