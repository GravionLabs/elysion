import type { TemplateContent, TemplateInfo } from '../../app/board/template-api';
import type { Language } from '../../app/shared/language';
import type { DemoTemplate } from '../store/demo-data';
import type { DemoServices, Route, RouteCall, SceneName } from './http';
import { badRequest, created, noContent, notFound, ok, refused } from './http';
import { newId } from './new-id';

/** A built-in template: what the API answers with in each language, and the name of its file in the business backend. */
interface BuiltIn {
  readonly id: string;
  readonly sceneName: SceneName;
  readonly en: TemplateInfo;
  readonly de: TemplateInfo;
}

type Texts = Pick<TemplateInfo, 'name' | 'description'>;

const builtIn = (
  id: string,
  sceneName: SceneName,
  group: 'basics' | 'retrospectives' | 'planning',
  en: Texts,
  de: Texts,
): BuiltIn => {
  const same = { id, isBuiltIn: true, createdAt: '2026-10-06T00:00:00+00:00', group };
  return { id, sceneName, en: { ...same, ...en }, de: { ...same, ...de } };
};

/** The built-in templates of the business backend (`BuiltInTemplates.cs`), with the same ids and texts. */
export const BRAINSTORMING = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b03',
  'brainstorming',
  'basics',
  {
    name: 'Brainstorming',
    description: 'A topic in the middle with room for ideas around it.',
  },
  {
    name: 'Brainstorming',
    description: 'Ein Thema in der Mitte mit Platz für Ideen drumherum.',
  },
);
export const KANBAN = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b02',
  'kanban',
  'basics',
  {
    name: 'Kanban',
    description: 'To do, Doing and Done columns with a few task cards.',
  },
  {
    name: 'Kanban',
    description:
      'Die Spalten „Zu erledigen“, „In Arbeit“ und „Erledigt“ mit einigen Aufgabenkarten.',
  },
);
export const RETROSPECTIVE = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b01',
  'retrospective',
  'retrospectives',
  {
    name: 'Retrospective',
    description: 'Three columns for what went well, what to improve and the actions that follow.',
  },
  {
    name: 'Retrospektive',
    description:
      'Drei Spalten für das, was gut lief, was besser werden soll, und die Maßnahmen daraus.',
  },
);
export const WELCOME = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b04',
  'welcome',
  'basics',
  {
    name: 'Welcome to Elysion',
    description: 'Short notes on sticky notes, voting, the timer and sharing.',
  },
  {
    name: 'Willkommen bei Elysion',
    description: 'Kurze Notizen zu Haftnotizen, Abstimmung, Timer und Teilen.',
  },
);

const BIG_RETRO = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b05',
  'big-retro',
  'retrospectives',
  {
    name: 'Big retrospective',
    description:
      'Eight areas in 75 minutes: mood, past actions, collect, prioritize, causes, actions, feedback.',
  },
  {
    name: 'Große Retrospektive',
    description:
      'Acht Bereiche in 75 Minuten: Stimmung, alte Maßnahmen, Sammeln, Gewichten, Ursachen, Konsequenzen, Feedback.',
  },
);
const SAILBOAT_RETRO = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b06',
  'sailboat-retro',
  'retrospectives',
  {
    name: 'Sailboat retrospective',
    description: 'Wind, anchor, island and reefs: a retrospective in pictures, 60 minutes.',
  },
  {
    name: 'Segelboot-Retrospektive',
    description: 'Wind, Anker, Insel und Riffe: eine Retrospektive in Bildern, 60 Minuten.',
  },
);
const BACKLOG_REFINEMENT = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b07',
  'backlog-refinement',
  'planning',
  {
    name: 'Backlog refinement',
    description: 'Understand, split and estimate stories until they are ready, 60 minutes.',
  },
  {
    name: 'Backlog Refinement',
    description: 'Storys verstehen, schneiden und schätzen, bis sie bereit sind, 60 Minuten.',
  },
);
const SPRINT_PLANNING = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b08',
  'sprint-planning',
  'planning',
  {
    name: 'Sprint planning',
    description: 'Goal, capacity, selection and plan for the next sprint, 90 minutes.',
  },
  {
    name: 'Sprint Planning',
    description: 'Ziel, Kapazität, Auswahl und Plan für den nächsten Sprint, 90 Minuten.',
  },
);
const STORY_MAPPING = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b09',
  'story-mapping',
  'planning',
  {
    name: 'Story mapping',
    description: "From the users' journey to the first release, 120 minutes.",
  },
  {
    name: 'Story Mapping',
    description: 'Vom Weg der Nutzer zum ersten Release, 120 Minuten.',
  },
);
const PROJECT_KICKOFF = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b0a',
  'project-kickoff',
  'planning',
  {
    name: 'Project kickoff',
    description: 'Goal, roles, risks and the first steps of a project, 90 minutes.',
  },
  {
    name: 'Projekt-Kickoff',
    description: 'Ziel, Rollen, Risiken und die ersten Schritte eines Projekts, 90 Minuten.',
  },
);
const POSTMORTEM = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b0b',
  'postmortem',
  'retrospectives',
  {
    name: 'Postmortem',
    description: 'What happened, why, and what we change, without blame, 60 minutes.',
  },
  {
    name: 'Post-mortem',
    description: 'Was geschah, warum, und was wir ändern, ohne Schuldzuweisung, 60 Minuten.',
  },
);
const ARCHITECTURE_WORKSHOP = builtIn(
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b0c',
  'architecture-workshop',
  'planning',
  {
    name: 'Architecture workshop',
    description: 'Context, quality goals, options and a decision, 90 minutes.',
  },
  {
    name: 'Architektur-Workshop',
    description: 'Kontext, Qualitätsziele, Optionen und eine Entscheidung, 90 Minuten.',
  },
);

const BUILT_IN_TEMPLATES: readonly BuiltIn[] = [
  BRAINSTORMING,
  KANBAN,
  RETROSPECTIVE,
  WELCOME,
  BIG_RETRO,
  SAILBOAT_RETRO,
  BACKLOG_REFINEMENT,
  SPRINT_PLANNING,
  STORY_MAPPING,
  PROJECT_KICKOFF,
  POSTMORTEM,
  ARCHITECTURE_WORKSHOP,
];

/** In each language by name, compared as the business backend does (ordinal). */
const listedIn = (language: Language): TemplateInfo[] =>
  BUILT_IN_TEMPLATES.map((template) => template[language]).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  );

/** The built-in template with this id, or `undefined`. */
export const builtInTemplate = (id: string | undefined): BuiltIn | undefined =>
  BUILT_IN_TEMPLATES.find((template) => template.id === id);

/** A built-in template with its scene in `language`, or `null` when there is none with this id. */
export async function templateContent(
  id: string,
  language: Language,
  scenes: DemoServices['scenes'],
): Promise<TemplateContent | null> {
  const template = builtInTemplate(id);
  return template
    ? {
        ...template[language],
        scene: await scenes(template.sceneName, language),
      }
    : null;
}

/** The language a call asks for; anything but German is English, as in the business backend. */
const languageOf = ({ query }: RouteCall): Language =>
  query.getAll('language').join() === 'de' ? 'de' : 'en';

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
  group: null,
});

/** Whether the text is an `.excalidraw` file: an object of type `excalidraw` with an `elements` array. */
function isScene(scene: string): boolean {
  if (scene.length > MAX_SCENE_LENGTH) return false;
  try {
    const parsed = JSON.parse(scene) as {
      type?: unknown;
      elements?: unknown;
    } | null;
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
    return {
      refused: `The name must be between 1 and ${MAX_NAME_LENGTH} characters.`,
    };
  }
  const text = description ?? '';
  if (typeof text !== 'string' || text.trim().length > MAX_DESCRIPTION_LENGTH) {
    return {
      refused: `The description can have up to ${MAX_DESCRIPTION_LENGTH} characters.`,
    };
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
  if (builtInTemplate(id)) {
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
    answer: (call) =>
      call.store.transaction('read', ({ templates }) =>
        ok([
          ...listedIn(languageOf(call)),
          ...templates.sort((a, b) => a.name.localeCompare(b.name)).map(info),
        ]),
      ),
  },
  { method: 'POST', path: '/api/templates', answer: create },
  {
    method: 'GET',
    path: '/api/templates/:id',
    answer: async (call) => {
      const id = call.params['id'].toLowerCase();
      const template =
        (await templateContent(id, languageOf(call), call.scenes)) ??
        (await ownContent(id, call.store));
      return template ? ok(template) : notFound();
    },
  },
  { method: 'DELETE', path: '/api/templates/:id', answer: remove },
];
