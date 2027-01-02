/**
 * The templates of the business backend become boards through this service (#1386): each one can be written whole, as the
 * backend sends it (without `index`, so the order of the file is the drawing order).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { planAgenda } from './plan-agenda.js';
import { encodeWrites, planElementsWrite } from './write-elements.js';

const DIRECTORY = fileURLToPath(
  new URL('../../../business-backend/src/Elysion.BusinessBackend.Api/Templates/', import.meta.url),
);

interface TemplateFile {
  elements: Array<Record<string, unknown> & { id: string }>;
  elysionAgenda?: Array<Record<string, unknown>>;
}

const files = readdirSync(DIRECTORY, { recursive: true, encoding: 'utf8' }).filter((file) =>
  file.endsWith('.excalidraw'),
);

it('finds the templates', () => {
  expect(files).toContain('retrospective.excalidraw');
});

describe.each(files)('%s', (file) => {
  it('is written with the ids, the customData, the drawing order and the agenda of the file', () => {
    const template = JSON.parse(readFileSync(DIRECTORY + file, 'utf8')) as TemplateFile;
    const sent = template.elements.map(({ index: _index, ...element }) => element);

    const { writes } = planElementsWrite(new Y.Doc(), 'replace', sent);
    const board = new Y.Doc();
    Y.applyUpdate(
      board,
      encodeWrites(new Y.Doc(), writes, planAgenda(template.elysionAgenda ?? [])),
    );

    const elements = [...board.getMap<Record<string, unknown>>('elements').values()].sort((a, b) =>
      String(a.index) < String(b.index) ? -1 : 1,
    );
    expect(elements.map(({ id, customData }) => [id, customData])).toEqual(
      template.elements.map(({ id, customData }) => [id, customData]),
    );
    const agenda = board.getMap('session').get('agenda') as { items: unknown[] } | undefined;
    expect(agenda?.items ?? []).toEqual(
      (template.elysionAgenda ?? []).map((item) => expect.objectContaining(item)),
    );
  });
});
