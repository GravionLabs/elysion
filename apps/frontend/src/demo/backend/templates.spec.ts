import type { TemplateContent, TemplateInfo } from '../../app/board/template-api';
import { MemoryStore } from '../store/memory-store';
import { handle } from './handle';
import type { SceneName } from './http';
import { firstVisit } from './seed';
import { MAX_TEMPLATES, WELCOME } from './templates';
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
    call('POST', '/api/templates', {
      name: 'Mine',
      description: '',
      scene: SCENE,
      ...more,
    });

  beforeEach(() => {
    store = new MemoryStore(() => firstVisit(new Date('2027-01-02T10:00:00.000Z')));
  });

  it.each([
    ['', 'Sailboat retrospective', 'Welcome to Elysion', 'voting'],
    ['?language=en', 'Sailboat retrospective', 'Welcome to Elysion', 'voting'],
    ['?language=fr', 'Sailboat retrospective', 'Welcome to Elysion', 'voting'],
    ['?language=de', 'Segelboot-Retrospektive', 'Willkommen bei Elysion', 'Abstimmung'],
  ])('has the built-in templates in the language of "%s"', async (query, retro, welcome, text) => {
    const all = (await call('GET', `/api/templates${query}`)).body as TemplateInfo[];
    const one = (await call('GET', `/api/templates/${WELCOME.id}${query}`)).body as TemplateContent;

    expect(all).toHaveLength(9);
    expect(all.map((t) => t.name)).toEqual(expect.arrayContaining([retro, welcome]));
    expect(all.map((t) => t.name)).toEqual(all.map((t) => t.name).sort());
    expect(one.description).toContain(text);
    expect(one.scene).toContain(`"${welcome}"`);
  });

  it.each([
    [
      '05',
      'big-retro',
      'Big retrospective',
      'Eight areas in 75 minutes: mood, past actions, collect, prioritize, causes, actions, feedback.',
      'Große Retrospektive',
      'Acht Bereiche in 75 Minuten: Stimmung, alte Maßnahmen, Sammeln, Gewichten, Ursachen, Konsequenzen, Feedback.',
    ],
    [
      '06',
      'sailboat-retro',
      'Sailboat retrospective',
      'Wind, anchor, island and reefs: a retrospective in pictures, 60 minutes.',
      'Segelboot-Retrospektive',
      'Wind, Anker, Insel und Riffe: eine Retrospektive in Bildern, 60 Minuten.',
    ],
    [
      '07',
      'backlog-refinement',
      'Backlog refinement',
      'Understand, split and estimate stories until they are ready, 60 minutes.',
      'Backlog Refinement',
      'Storys verstehen, schneiden und schätzen, bis sie bereit sind, 60 Minuten.',
    ],
    [
      '08',
      'sprint-planning',
      'Sprint planning',
      'Goal, capacity, selection and plan for the next sprint, 90 minutes.',
      'Sprint Planning',
      'Ziel, Kapazität, Auswahl und Plan für den nächsten Sprint, 90 Minuten.',
    ],
    [
      '09',
      'story-mapping',
      'Story mapping',
      "From the users' journey to the first release, 120 minutes.",
      'Story Mapping',
      'Vom Weg der Nutzer zum ersten Release, 120 Minuten.',
    ],
    [
      '0a',
      'project-kickoff',
      'Project kickoff',
      'Goal, roles, risks and the first steps of a project, 90 minutes.',
      'Projekt-Kickoff',
      'Ziel, Rollen, Risiken und die ersten Schritte eines Projekts, 90 Minuten.',
    ],
    [
      '0b',
      'postmortem',
      'Postmortem',
      'What happened, why, and what we change, without blame, 60 minutes.',
      'Post-mortem',
      'Was geschah, warum, und was wir ändern, ohne Schuldzuweisung, 60 Minuten.',
    ],
    [
      '0c',
      'architecture-workshop',
      'Architecture workshop',
      'Context, quality goals, options and a decision, 90 minutes.',
      'Architektur-Workshop',
      'Kontext, Qualitätsziele, Optionen und eine Entscheidung, 90 Minuten.',
    ],
  ])(
    'has the workshop template %s (%s) with its file',
    async (id, file, en, enText, de, deText) => {
      const path = `/api/templates/0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b${id}`;
      for (const [language, name, description] of [
        ['en', en, enText],
        ['de', de, deText],
      ] as const) {
        const one = (await call('GET', `${path}?language=${language}`)).body as TemplateContent;

        expect(one).toMatchObject({ name, description, isBuiltIn: true });
        expect(one.scene).toBe(await testServices(store).scenes(file as SceneName, language));
        expect(JSON.parse(one.scene)).toHaveProperty('elysionAgenda');
      }
      expect((await list()).find((t) => t.name === en)).not.toHaveProperty('scene');
    },
  );

  it.each(['01', '02', '03'])('does not know the removed template %s', async (suffix) => {
    const path = `/api/templates/0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b${suffix}`;

    expect((await call('GET', path)).status).toBe(404);
    expect((await call('DELETE', path)).status).toBe(404);
  });

  it('names the group of each built-in template', async () => {
    const names = async (group: string) =>
      (await list()).filter((t) => t.group === group).map((t) => t.name);

    expect(await names('basics')).toEqual(['Welcome to Elysion']);
    expect(await names('retrospectives')).toEqual([
      'Big retrospective',
      'Postmortem',
      'Sailboat retrospective',
    ]);
    expect(await names('planning')).toEqual([
      'Architecture workshop',
      'Backlog refinement',
      'Project kickoff',
      'Sprint planning',
      'Story mapping',
    ]);
  });

  it('saves a template, listed after the built-in ones by name, and answers with its scene', async () => {
    await save({ name: 'Zulu' });
    const { status, body } = await save({
      name: ' Alpha ',
      description: ' Weekly ',
    });
    const saved = body as TemplateContent;

    expect(status).toBe(201);
    expect(saved).toMatchObject({
      name: 'Alpha',
      description: 'Weekly',
      isBuiltIn: false,
      group: null,
    });
    expect((await list()).slice(9).map((t) => t.name)).toEqual(['Alpha', 'Zulu']);
    expect((await list())[9]).not.toHaveProperty('scene');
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
    expect(await list()).toHaveLength(9);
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
    expect(await list()).toHaveLength(9);
    expect((await call('GET', `/api/templates/${id}`)).status).toBe(404);
    expect(await store.file(`templates/${id}`)).toBeNull();
    expect((await call('DELETE', `/api/templates/${id}`)).status).toBe(404);
  });

  it('does not delete a built-in template', async () => {
    expect((await call('DELETE', `/api/templates/${WELCOME.id}`)).status).toBe(403);
    expect(await list()).toHaveLength(9);
  });

  it('brings back the first visit after a reset', async () => {
    await save();

    await store.clear();

    expect(await list()).toHaveLength(9);
  });
});
