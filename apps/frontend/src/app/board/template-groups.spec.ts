import type { TemplateInfo } from './template-api';
import { groupTemplates } from './template-groups';

const template = (name: string, group?: string | null, isBuiltIn = true): TemplateInfo => ({
  id: name,
  name,
  description: '',
  isBuiltIn,
  createdAt: '',
  group,
});

const shown = (...args: Parameters<typeof groupTemplates>) =>
  groupTemplates(...args).map(({ title, templates }) => [title, templates.map((t) => t.name)]);

describe('groupTemplates', () => {
  it('orders the groups, and the templates within each by name', () => {
    expect(
      shown([
        template('Mine', null, false),
        template('Story mapping', 'planning'),
        template('Welcome to Elysion', 'basics'),
        template('Sailboat retrospective', 'retrospectives'),
        template('Backlog refinement', 'planning'),
        template('Kanban', 'basics'),
        template('Postmortem', 'retrospectives'),
        template('A retro of mine', null, false),
      ]),
    ).toEqual([
      ['Basics', ['Kanban', 'Welcome to Elysion']],
      ['Retrospectives', ['Postmortem', 'Sailboat retrospective']],
      ['Planning and workshops', ['Backlog refinement', 'Story mapping']],
      ['My templates', ['A retro of mine', 'Mine']],
    ]);
  });

  it.each([
    ['an unknown group', 'design'],
    ['a group of null', null],
    ['no group', undefined],
  ])('shows a built-in template with %s under Basics', (_, group) => {
    expect(shown([template('New one', group)])).toEqual([['Basics', ['New one']]]);
  });

  it("shows a user's template under My templates, whatever group it names", () => {
    expect(shown([template('Mine', 'planning', false)])).toEqual([['My templates', ['Mine']]]);
  });

  it('leaves out a group without templates', () => {
    expect(shown([template('Postmortem', 'retrospectives')])).toEqual([
      ['Retrospectives', ['Postmortem']],
    ]);
    expect(shown([])).toEqual([]);
  });

  it('keeps an empty Basics group for the Blank tile of the dialog', () => {
    expect(shown([template('Postmortem', 'retrospectives')], { keepBasics: true })).toEqual([
      ['Basics', []],
      ['Retrospectives', ['Postmortem']],
    ]);
  });

  it('does not change the list it is given', () => {
    const templates = [template('b'), template('a')];

    groupTemplates(templates);

    expect(templates.map((t) => t.name)).toEqual(['b', 'a']);
  });
});
