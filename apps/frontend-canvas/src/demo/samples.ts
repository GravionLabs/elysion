/**
 * The workshop templates the demo offers as samples (#1368). The files stay in the backend, which ships them: Vite only
 * takes their addresses and copies them next to the demo, so a scene is loaded when it is chosen.
 */
import type { Locale } from '../i18n';

export interface Sample {
  /** The name of the file, the same in both languages. */
  file: string;
  name: Record<Locale, string>;
  /** What the list says about the board, without loading it; held to the files by the test. */
  minutes: number;
  areas: number;
}

const sample = (file: string, en: string, de: string, minutes: number, areas: number): Sample => ({
  file,
  name: { en, de },
  minutes,
  areas,
});

export const SAMPLES: readonly Sample[] = [
  sample('big-retro', 'Big retrospective', 'Große Retrospektive', 75, 8),
  sample('sailboat-retro', 'Sailboat retrospective', 'Segelboot-Retrospektive', 60, 6),
  sample('backlog-refinement', 'Backlog refinement', 'Backlog Refinement', 60, 7),
  sample('sprint-planning', 'Sprint planning', 'Sprint Planning', 90, 7),
  sample('story-mapping', 'Story mapping', 'Story Mapping', 120, 7),
  sample('project-kickoff', 'Project kickoff', 'Projekt-Kickoff', 90, 8),
  sample('postmortem', 'Postmortem', 'Post-mortem', 60, 7),
  sample('architecture-workshop', 'Architecture workshop', 'Architektur-Workshop', 90, 7),
];

/** The addresses of the files, by their path from here. */
const ADDRESSES = import.meta.glob<string>(
  '../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/workshops/*/*.excalidraw',
  { query: '?url', import: 'default', eager: true },
);

/** Where the scene of a sample in a language is, or `undefined` when there is no such file. */
export function sampleAddress(
  file: string,
  locale: Locale,
  addresses: Readonly<Record<string, string>> = ADDRESSES,
): string | undefined {
  const end = `/workshops/${locale}/${file}.excalidraw`;
  return Object.entries(addresses).find(([path]) => path.endsWith(end))?.[1];
}
