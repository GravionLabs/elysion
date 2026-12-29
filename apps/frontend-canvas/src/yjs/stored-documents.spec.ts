/**
 * The documents stored by earlier releases stay readable (#1226, ADR 0037 area 2). The realtime service and the BFF read the same
 * files in their own `stored-documents.spec.ts`. When to add one: docs/agents-md-refs/releases-and-dependencies.md.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { restoreAppState } from '@excalidraw/excalidraw';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import * as Y from 'yjs';
import { describe, expect, it, vi } from 'vitest';
import { readGrid } from '../board-settings';
import { readThreads } from '../comments/comments';
import { readAgenda } from '../facilitation/agenda';
import { readPresenter, readSummon } from '../facilitation/presenter';
import { readTimer } from '../facilitation/timer';
import { dropLegacyVoting } from '../facilitation/voting-legacy';
import { ExcalidrawYjsBinding } from './excalidraw-binding';
import { buildStoredBoard, contentOf, type DocumentContent } from './write-stored-document';

const DIRECTORY = join(process.cwd(), 'src/fixtures/stored-documents');
const WRITE_COMMAND =
  'STORED_DOCUMENT_RELEASE=<release that ships the change, e.g. v0.6.0> pnpm --filter @elysion/frontend-canvas stored-document';

type Stored = DocumentContent & { release: string };

const nameOf = (number: number) => String(number).padStart(3, '0');

/** The files that are missing from `001` up to the highest number among `files`. */
function missingFiles(files: readonly string[]): string[] {
  const numbers = files.flatMap((file) => /^(\d{3})\.(yjs|json)$/.exec(file)?.[1] ?? []);
  const highest = Math.max(1, ...numbers.map(Number));
  return Array.from({ length: highest }, (_, index) => nameOf(index + 1))
    .flatMap((name) => [`${name}.json`, `${name}.yjs`])
    .filter((file) => !files.includes(file));
}

const documents = readdirSync(DIRECTORY)
  .filter((file) => /^\d{3}\.yjs$/.test(file))
  .map((file) => file.slice(0, 3))
  .sort();

const expectedOf = (name: string): Stored =>
  JSON.parse(readFileSync(join(DIRECTORY, `${name}.json`), 'utf8'));

function load(name: string): Y.Doc {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, readFileSync(join(DIRECTORY, `${name}.yjs`)));
  return doc;
}

/** Writes the next document; an existing file is never overwritten. */
function writeNext(doc: Y.Doc, today: DocumentContent): void {
  const release = process.env['STORED_DOCUMENT_RELEASE'];
  if (!release) throw new Error(`Name the release: ${WRITE_COMMAND}`);
  const name = nameOf(Number(documents.at(-1) ?? 0) + 1);
  writeFileSync(join(DIRECTORY, `${name}.yjs`), Y.encodeStateAsUpdate(doc), { flag: 'wx' });
  writeFileSync(
    join(DIRECTORY, `${name}.json`),
    `${JSON.stringify({ release, ...today }, null, 2)}\n`,
    { flag: 'wx' },
  );
}

/** As much of Excalidraw as `ExcalidrawYjsBinding.attach` uses. */
function sceneApi() {
  let elements: readonly OrderedExcalidrawElement[] = [];
  const api = {
    getSceneElementsIncludingDeleted: () => elements,
    getAppState: () => restoreAppState(null, null),
    getFiles: () => ({}),
    addFiles: () => {},
    updateScene: (scene: { elements: readonly OrderedExcalidrawElement[] }) => {
      elements = scene.elements;
    },
  } as unknown as ExcalidrawImperativeAPI;
  return { api, elements: () => elements };
}

describe('the stored documents', () => {
  it('match what the code of today writes, or a new one is asked for', () => {
    const doc = buildStoredBoard();
    const today = contentOf(doc);
    const newest = documents.at(-1);
    const { release: _release, ...stored } = newest ? expectedOf(newest) : { release: '' };

    if (process.env['UPDATE_STORED_DOCUMENT'] === '1') {
      if (JSON.stringify(sortKeys(today)) !== JSON.stringify(sortKeys(stored))) {
        writeNext(doc, today);
      }
      return;
    }

    expect(
      today,
      `What the canvas writes has changed. Keep the stored documents and write the next one: ${WRITE_COMMAND}`,
    ).toEqual(stored);
  });

  it('have no gap in their numbers', () => {
    expect(documents).toContain('001');
    expect(missingFiles(readdirSync(DIRECTORY))).toEqual([]);
    expect(existsSync(join(DIRECTORY, 'elements.json'))).toBe(true);
  });

  it('are reported as missing for every earlier number that is not there', () => {
    expect(missingFiles(['001.yjs', '001.json', '003.yjs', '003.json', 'elements.json'])).toEqual([
      '002.json',
      '002.yjs',
    ]);
    expect(missingFiles(['002.yjs', '002.json'])).toEqual(['001.json', '001.yjs']);
    expect(missingFiles(['001.json'])).toEqual(['001.yjs']);
  });
});

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value !== 'object' || value === null) return value;
  const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries.map(([key, child]) => [key, sortKeys(child)]));
}

describe.each(documents)('the canvas reads stored document %s', (name) => {
  const { release, content } = expectedOf(name);
  // oxlint-disable-next-line typescript/no-explicit-any -- parsed JSON of a stored file
  const session = content['session'] as Record<string, any>;

  it('names the release it stands for', () => {
    expect(release).toMatch(/^v\d+\.\d+\.\d+$/);
  });

  it('puts every element into the scene, the deleted one as deleted', () => {
    const binding = new ExcalidrawYjsBinding(load(name));
    const scene = sceneApi();

    binding.attach(scene.api);

    const byId = Object.fromEntries(scene.elements().map((element) => [element.id, element]));
    expect(byId).toEqual(content['elements']);
    binding.destroy();
  });

  it('fetches the file of the image by its reference', async () => {
    const binding = new ExcalidrawYjsBinding(load(name), {
      fileStore: () => store,
    });
    const store = {
      put: vi.fn(),
      get: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
    };

    binding.attach(sceneApi().api);

    await vi.waitFor(() => expect(store.get).toHaveBeenCalled());
    expect(store.get.mock.calls).toEqual(Object.keys(content['files']).map((id) => [id]));
    binding.destroy();
  });

  it('finds the grid, the timer, the agenda, the presentation and the comments', () => {
    const doc = load(name);

    expect(readGrid(doc)).toMatchObject(content['meta']['grid'] as object);
    expect(readTimer(doc)).toMatchObject(session['timer']);
    expect(readAgenda(doc)).toMatchObject(session['agenda'].items);
    expect(readPresenter(doc)).toMatchObject(session['presenter']);
    expect(readSummon(doc)).toMatchObject(session['summon']);

    const threads = Object.fromEntries(readThreads(doc).map((thread) => [thread.id, thread]));
    const stored = Object.values<Record<string, unknown>>(session['comments']);
    expect(Object.keys(threads)).toHaveLength(stored.length);
    for (const { replies, ...thread } of stored) {
      expect(threads[thread['id'] as string]).toMatchObject({ ...thread, messages: replies });
    }
  });

  it('drops the old open voting and reports its counts', () => {
    const doc = load(name);

    expect(dropLegacyVoting(doc)).toEqual({
      name: 'What first?',
      top: [
        { label: 'Ship it', count: 2 },
        { label: 'rectangle', count: 1 },
      ],
    });
    expect(doc.getMap('session').has('voting')).toBe(false);
  });
});
