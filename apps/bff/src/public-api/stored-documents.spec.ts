/**
 * The public API reads the documents stored by earlier releases (#1226). The canvas keeps them and says how one is added:
 * apps/frontend-canvas/src/yjs/stored-documents.spec.ts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { sceneOf } from './scene.js';

const DIRECTORY = fileURLToPath(
  new URL('../../../frontend-canvas/src/fixtures/stored-documents/', import.meta.url),
);

const documents = readdirSync(DIRECTORY)
  .filter((file) => /^\d{3}\.yjs$/.test(file))
  .map((file) => file.slice(0, 3));

const link = (fileId: string) => `/files/${fileId}`;

it('finds the stored documents', () => {
  expect(documents).toContain('001');
});

describe.each(documents)('sceneOf for stored document %s', (name) => {
  const { content } = JSON.parse(readFileSync(`${DIRECTORY}${name}.json`, 'utf8'));
  const scene = () => sceneOf(readFileSync(`${DIRECTORY}${name}.yjs`), link);

  it('answers the live elements', () => {
    const live = Object.values<Record<string, unknown>>(content.elements).filter(
      (element) => element['isDeleted'] !== true,
    );

    const elements = scene().elements;

    expect(Object.fromEntries(elements.map((element) => [element['id'], element]))).toEqual(
      Object.fromEntries(live.map((element) => [element['id'], element])),
    );
  });

  it('answers the files as links', () => {
    expect(scene().files).toEqual(
      Object.fromEntries(
        Object.entries<object>(content.files).map(([id, file]) => [
          id,
          { ...file, id, url: link(id) },
        ]),
      ),
    );
  });
});
