import type { TemplateInfo } from '../../app/board/template-api';
import type { Route } from './http';
import { ok } from './http';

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

/** By name, as the business backend lists them. */
export const BUILT_IN_TEMPLATES: readonly TemplateInfo[] = [
  BRAINSTORMING,
  KANBAN,
  RETROSPECTIVE,
  WELCOME,
];

export const templateRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/templates',
    answer: () => ok(BUILT_IN_TEMPLATES),
  },
];
