import type { Language } from '../shared/language';
import type { TemplateContent, TemplateInfo } from './template-api';

/**
 * The German texts of the built-in templates (#950). The backend seeds them in English (`BuiltInTemplates.cs`
 * and the embedded scenes) and the app has one copy per language, so the frontend replaces the name, the
 * description and the texts on the board by the id of the template; an unknown id (a template added later) and
 * every user template keep what the API returned. The English texts here must equal the backend's, because the
 * texts on the board are found by their English text.
 */
interface GermanTemplate {
  name: string;
  description: string;
  /** English text on the board → German text. */
  texts: Record<string, string>;
}

const GERMAN: Record<string, GermanTemplate> = {
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b01': {
    name: 'Retrospektive',
    description:
      'Drei Spalten für das, was gut lief, was besser werden soll, und die Maßnahmen daraus.',
    texts: {
      'Went well': 'Lief gut',
      'To improve': 'Zu verbessern',
      Actions: 'Maßnahmen',
      'Add a note': 'Notiz hinzufügen',
    },
  },
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b02': {
    name: 'Kanban',
    description:
      'Die Spalten „Zu erledigen“, „In Arbeit“ und „Erledigt“ mit einigen Aufgabenkarten.',
    texts: { 'To do': 'Zu erledigen', Doing: 'In Arbeit', Done: 'Erledigt', Task: 'Aufgabe' },
  },
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b03': {
    name: 'Brainstorming',
    description: 'Ein Thema in der Mitte mit Platz für Ideen drumherum.',
    texts: { Topic: 'Thema', Idea: 'Idee' },
  },
  // The sample board of the first run (#960).
  '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b04': {
    name: 'Willkommen bei Elysion',
    description: 'Kurze Notizen zu Haftnotizen, Abstimmung, Timer und Teilen.',
    texts: {
      'Welcome to Elysion': 'Willkommen bei Elysion',
      'Add a note with\nSticky note in\nthe toolbar':
        'Mit Haftnotiz in der\nWerkzeugleiste eine\nNotiz hinzufügen',
      'Double-click a note\nto change its text': 'Doppelklick auf eine\nNotiz ändert\nihren Text',
      'Drag notes to\ngroup them': 'Notizen ziehen,\num sie zu gruppieren',
      'Voting in the top bar:\neveryone votes\non the notes':
        'Abstimmung oben:\nalle stimmen über\ndie Notizen ab',
      'Timer in the top bar\nkeeps a session\non time':
        'Der Timer oben\nhält eine Sitzung\nim Zeitplan',
      'Share invites others\nto this board': 'Mit Teilen lädst du\nandere zu diesem\nBoard ein',
      'Delete this board\nwhen you no longer\nneed it':
        'Lösche dieses Board,\nwenn du es nicht\nmehr brauchst',
    },
  },
};

/** The name and description of a template in the language; a user template is returned as it is. */
export function localizeTemplateInfo<T extends TemplateInfo>(template: T, language: Language): T {
  const german = language === 'de' && template.isBuiltIn ? GERMAN[template.id] : undefined;
  return german ? { ...template, name: german.name, description: german.description } : template;
}

/** A template with its scene: the info as above and the texts on the board in the language. */
export function localizeTemplate(template: TemplateContent, language: Language): TemplateContent {
  const german = language === 'de' && template.isBuiltIn ? GERMAN[template.id] : undefined;
  if (!german) {
    return template;
  }
  const info = localizeTemplateInfo(template, language);
  try {
    const scene = JSON.parse(template.scene) as {
      elements?: { text?: unknown; originalText?: unknown }[];
    };
    for (const element of scene.elements ?? []) {
      for (const key of ['text', 'originalText'] as const) {
        const value = element[key];
        if (typeof value === 'string' && Object.hasOwn(german.texts, value)) {
          element[key] = german.texts[value];
        }
      }
    }
    return { ...info, scene: JSON.stringify(scene) };
  } catch {
    return info; // a scene that is not JSON is the canvas's to refuse
  }
}
