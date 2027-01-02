import type { TemplateInfo } from './template-api';

/** The groups in the order in which they are shown; `own` holds the user's templates. */
const GROUP_KEYS = ['basics', 'retrospectives', 'planning', 'own'] as const;

export type TemplateGroupKey = (typeof GROUP_KEYS)[number];

export interface TemplateGroup {
  readonly key: TemplateGroupKey;
  /** The heading, in the language of the app. */
  readonly title: string;
  /** By name. */
  readonly templates: readonly TemplateInfo[];
}

/** Read at the call, so that the texts are translated when they are shown. */
const titles = (): Record<TemplateGroupKey, string> => ({
  basics: $localize`:@@templates.group.basics:Basics`,
  retrospectives: $localize`:@@templates.group.retrospectives:Retrospectives`,
  planning: $localize`:@@templates.group.planning:Planning and workshops`,
  own: $localize`:@@templates.group.own:My templates`,
});

/** A user's template is their own; a built-in one with a group this app does not know is a basic one. */
function keyOf({ isBuiltIn, group }: TemplateInfo): TemplateGroupKey {
  if (!isBuiltIn) return 'own';
  return group === 'retrospectives' || group === 'planning' ? group : 'basics';
}

/**
 * The templates in their groups, as the New board dialog, the empty overview and the Templates menu show them. A group
 * without templates is left out; `keepBasics` keeps Basics for the dialog, which puts its Blank tile there.
 */
export function groupTemplates(
  templates: readonly TemplateInfo[],
  { keepBasics = false } = {},
): TemplateGroup[] {
  const title = titles();
  return GROUP_KEYS.map((key) => ({
    key,
    title: title[key],
    templates: templates
      .filter((template) => keyOf(template) === key)
      .sort((a, b) => a.name.localeCompare(b.name)),
  })).filter((group) => group.templates.length > 0 || (keepBasics && group.key === 'basics'));
}
