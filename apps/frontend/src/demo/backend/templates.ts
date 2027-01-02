import type { TemplateContent, TemplateInfo } from '../../app/board/template-api';
import type { DemoTemplate } from '../store/demo-data';
import type { DemoServices, Route, RouteCall, SceneName } from './http';
import { badRequest, created, noContent, notFound, ok, refused } from './http';
import { newId } from './new-id';

const builtIn = (id: string, name: string, description: string): TemplateInfo => ({
  id,
  name,
  description,
  isBuiltIn: true,
  createdAt: '2026-10-06T00:00:00+00:00',
});

/** The built-in templates of the business backend (`BuiltInTemplates.cs`), with the same ids and texts. */
export const BRAINSTORMING = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b03',
  'Brainstorming',
  'A topic in the middle with room for ideas around it.',
);
export const KANBAN = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b02',
  'Kanban',
  'To do, Doing and Done columns with a few task cards.',
);
export const RETROSPECTIVE = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b01',
  'Retrospective',
  'Three columns for what went well, what to improve and the actions that follow.',
);
export const WELCOME = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b04',
  'Welcome to Elysion',
  'Short notes on sticky notes, voting, the timer and sharing.',
);

/** The name of each template's file in `Templates/` of the business backend, which the demo build takes as it is. */
const SCENE_NAMES = new Map<TemplateInfo, SceneName>([
  [BRAINSTORMING, 'brainstorming'],
  [KANBAN, 'kanban'],
  [RETROSPECTIVE, 'retrospective'],
  [WELCOME, 'welcome'],
]);

/** By name, as the business backend lists them. */
export const BUILT_IN_TEMPLATES: readonly TemplateInfo[] = [...SCENE_NAMES.keys()];

/** A template with its scene, in English as the business backend has it, or `null` when there is none with this id. */
export async function templateContent(
  id: string,
  scenes: DemoServices['scenes'],
): Promise<TemplateContent | null> {
  for (const [template, name] of SCENE_NAMES) {
    if (template.id === id) return { ...template, scene: await scenes(name) };
  }
  return null;
}

/** The limits of the business backend (`Template.cs` and the defaults of `QuotaOptions.cs`). */
export const MAX_NAME_LENGTH = 120;
export const MAX_DESCRIPTION_LENGTH = 500;
export const MAX_SCENE_LENGTH = 5_000_000;
export const MAX_TEMPLATES = 100;
export const MAX_TEMPLATE_CHARACTERS = 20_000_000;

const sceneKey = (id: string) => `templates/${id}`;

/** The template as the API answers with it, without what only the demo keeps. */
const info = ({ id, name, description, isBuiltIn, createdAt }: DemoTemplate): TemplateInfo => ({
  id,
  name,
  description,
  isBuiltIn,
  createdAt,
});

/** Whether the text is an `.excalidraw` file: an object of type `excalidraw` with an `elements` array. */
function isScene(scene: string): boolean {
  if (scene.length > MAX_SCENE_LENGTH) return false;
  try {
    const parsed = JSON.parse(scene) as { type?: unknown; elements?: unknown } | null;
    return parsed?.type === 'excalidraw' && Array.isArray(parsed.elements);
  } catch {
    return false;
  }
}

/** What a template is saved with, or why it is refused. */
function newTemplate(
  body: unknown,
): { name: string; description: string; scene: string } | { refused: string } {
  const { name, description, scene } = (body ?? {}) as Record<string, unknown>;
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed.length < 1 || trimmed.length > MAX_NAME_LENGTH) {
    return { refused: `The name must be between 1 and ${MAX_NAME_LENGTH} characters.` };
  }
  const text = description ?? '';
  if (typeof text !== 'string' || text.trim().length > MAX_DESCRIPTION_LENGTH) {
    return { refused: `The description can have up to ${MAX_DESCRIPTION_LENGTH} characters.` };
  }
  if (typeof scene !== 'string' || !isScene(scene)) {
    return {
      refused: `The scene must be an .excalidraw file of at most ${MAX_SCENE_LENGTH} characters.`,
    };
  }
  return { name: trimmed, description: text.trim(), scene };
}

function create({ body, store, now }: RouteCall) {
  const checked = newTemplate(body);
  if ('refused' in checked) return badRequest(checked.refused);
  const { scene, name, description } = checked;
  const template: DemoTemplate = {
    id: newId(),
    name,
    description,
    isBuiltIn: false,
    createdAt: now.toISOString(),
    sceneLength: scene.length,
  };
  const bytes = new TextEncoder().encode(scene).buffer;
  return store.transaction('write', ({ templates }, files) => {
    if (templates.length >= MAX_TEMPLATES) {
      return refused(
        409,
        `You have ${MAX_TEMPLATES} templates, the most you may keep. Delete one to make another.`,
      );
    }
    const used = templates.reduce((sum, { sceneLength }) => sum + sceneLength, 0);
    if (used + scene.length > MAX_TEMPLATE_CHARACTERS) {
      return refused(
        409,
        'Your templates together are too large for this one. Delete one to make room.',
      );
    }
    templates.push(template);
    files.push({
      kind: 'put',
      key: sceneKey(template.id),
      file: { type: 'application/json', bytes },
    });
    return created({ ...info(template), scene });
  });
}

/** One of the visitor's templates with its scene, or `null`. */
async function ownContent(id: string, store: RouteCall['store']): Promise<TemplateContent | null> {
  const template = await store.transaction('read', ({ templates }) =>
    templates.find((candidate) => candidate.id === id),
  );
  if (!template) return null;
  const file = await store.file(sceneKey(id));
  return file ? { ...info(template), scene: new TextDecoder().decode(file.bytes) } : null;
}

function remove({ params, store }: RouteCall) {
  const id = params['id'].toLowerCase();
  if (BUILT_IN_TEMPLATES.some((template) => template.id === id)) {
    return refused(403, 'A built-in template cannot be deleted.');
  }
  return store.transaction('write', ({ templates }, files) => {
    const index = templates.findIndex((template) => template.id === id);
    if (index < 0) return notFound();
    templates.splice(index, 1);
    files.push({ kind: 'remove', key: sceneKey(id) });
    return noContent();
  });
}

export const templateRoutes: Route[] = [
  {
    // The built-in ones first, then the visitor's own by name, as the business backend lists them.
    method: 'GET',
    path: '/api/templates',
    answer: ({ store }) =>
      store.transaction('read', ({ templates }) =>
        ok([
          ...BUILT_IN_TEMPLATES,
          ...templates.sort((a, b) => a.name.localeCompare(b.name)).map(info),
        ]),
      ),
  },
  { method: 'POST', path: '/api/templates', answer: create },
  {
    method: 'GET',
    path: '/api/templates/:id',
    answer: async ({ params, scenes, store }) => {
      const id = params['id'].toLowerCase();
      const template = (await templateContent(id, scenes)) ?? (await ownContent(id, store));
      return template ? ok(template) : notFound();
    },
  },
  { method: 'DELETE', path: '/api/templates/:id', answer: remove },
];
