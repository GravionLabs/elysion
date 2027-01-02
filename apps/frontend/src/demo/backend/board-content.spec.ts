import type { BoardInfo } from '../../app/board/board-api';
import type { TemplateContent } from '../../app/board/template-api';
import { MemoryStore } from '../store/memory-store';
import { handle } from './handle';
import { firstVisit } from './seed';
import { SPRINT_PLANNING } from './templates';
import { MemoryDocuments, testServices } from './testing';

const NOW = new Date('2027-01-02T11:00:00.000Z');
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';
const PNG = '\x89PNG\r\n\x1a\n';
const IMAGE = 'a1b2c3d4e5';

/** A file of `size` bytes that starts with these characters. */
function file(start: string, type: string, size = start.length): Blob {
  const bytes = new Uint8Array(size);
  bytes.set(Array.from(start, (char) => char.charCodeAt(0)));
  return new Blob([bytes], { type });
}

describe('the content of a board in the demo backend', () => {
  let store: MemoryStore;
  let documents: MemoryDocuments;
  let planning: string;

  const call = (method: string, path: string, body?: unknown, language: 'en' | 'de' = 'en') =>
    handle({ method, path, body }, testServices(store, { documents, language }), NOW);
  const boards = async () => (await call('GET', '/api/boards')).body as BoardInfo[];
  const board = async (id: string) => (await call('GET', `/api/boards/${id}`)).body as BoardInfo;
  const putImage = (id: string, body: unknown = file(PNG, 'image/png'), fileId = IMAGE) =>
    call('PUT', `/api/boards/${id}/files/${fileId}`, body);
  const image = (id: string, fileId = IMAGE) => call('GET', `/api/boards/${id}/files/${fileId}`);
  const picture = (id: string) => call('GET', `/api/boards/${id}/thumbnail`);
  const size = (body: unknown) => (body as Blob).size;

  beforeEach(async () => {
    store = new MemoryStore(() => firstVisit(new Date('2027-01-02T10:00:00.000Z')));
    documents = new MemoryDocuments();
    planning = (await boards()).find(({ name }) => name === 'Sprint planning')!.id;
  });

  it('gives the starter template to one of two tabs, once', async () => {
    const path = `/api/boards/${planning}/starter-template`;

    const answers = await Promise.all([call('DELETE', path), call('DELETE', path)]);

    expect(answers).toEqual([
      { status: 200, body: { templateId: SPRINT_PLANNING.id } },
      { status: 204, body: null },
    ]);
    expect((await board(planning)).starterTemplateId).toBeNull();
  });

  it('has the scene of every built-in template', async () => {
    const templates = (await call('GET', '/api/templates')).body as { id: string }[];

    for (const { id } of templates) {
      const { status, body } = await call('GET', `/api/templates/${id}`);
      expect(status).toBe(200);
      const scene = JSON.parse((body as TemplateContent).scene) as { elements: unknown[] };
      expect(scene.elements.length).toBeGreaterThan(0);
    }
    expect((await call('GET', `/api/templates/${UNKNOWN_ID}`)).status).toBe(404);
  });

  it.each([
    ['en', 'Retrospective'],
    ['de', 'Retrospektive'],
  ] as const)(
    'opens a stored example board of a removed template blank, in "%s"',
    async (language, name) => {
      const removed = '0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b01';
      await store.transaction('write', (data) => {
        const stored = data.boards.find((candidate) => candidate.id === planning)!;
        Object.assign(stored, {
          name: 'Retrospective',
          starterTemplateId: removed,
          exampleTemplateId: removed,
        });
      });

      expect(
        (await call('GET', `/api/boards/${planning}`, undefined, language)).body,
      ).toMatchObject({ name, starterTemplateId: null, hasThumbnail: false });
      expect((await picture(planning)).status).toBe(404);
      expect(await call('DELETE', `/api/boards/${planning}/starter-template`)).toEqual({
        status: 204,
        body: null,
      });
    },
  );

  describe('an image', () => {
    it.each([
      ['PNG', PNG, 'image/png'],
      ['JPEG', '\xff\xd8\xff', 'image/jpeg'],
      ['GIF', 'GIF89a', 'image/gif'],
      ['WebP', 'RIFF\n\0\0\0WEBP', 'image/webp'],
    ])('that is a %s is stored and comes back', async (_, start, type) => {
      expect((await putImage(planning, file(start, type))).status).toBe(204);

      const { status, body } = await image(planning);
      expect(status).toBe(200);
      expect((body as Blob).type).toBe(type);
      expect(size(body)).toBe(start.length);
    });

    it.each([
      ['of another type', file('<svg/>', 'image/svg+xml'), 415],
      ['that is no file', 'text', 415],
      ['whose content is not its type', file('GIF89a', 'image/png'), 400],
      ['that is empty', file('', 'image/png'), 400],
      ['over 10 MiB', file(PNG, 'image/png', 10 * 1024 * 1024 + 1), 413],
    ])('%s is refused', async (_, body, status) => {
      expect((await putImage(planning, body)).status).toBe(status);
      expect((await image(planning)).status).toBe(404);
    });

    it('of exactly 10 MiB is stored', async () => {
      const body = file(PNG, 'image/png', 10 * 1024 * 1024);

      expect((await putImage(planning, body)).status).toBe(204);
    });

    it.each(['short', 'x'.repeat(65), 'with.a.dot'])('with the id %s is refused', async (id) => {
      expect((await putImage(planning, undefined, id)).status).toBe(400);
      expect((await image(planning, id)).status).toBe(404);
    });

    it('never replaces the one that is there', async () => {
      await putImage(planning);

      expect((await putImage(planning, file(PNG, 'image/png', 99))).status).toBe(204);

      expect(size((await image(planning)).body)).toBe(PNG.length);
    });

    it('is refused when the board has 200 already, unless it is one of them', async () => {
      await store.transaction('write', (data) => {
        data.images[planning] = Array.from({ length: 199 }, (_, i) => `stored-image-${i}`);
      });
      expect((await putImage(planning)).status).toBe(204);

      expect((await putImage(planning, undefined, 'one-too-many')).status).toBe(409);
      expect((await putImage(planning)).status).toBe(204);
    });
  });

  describe('the picture of the card', () => {
    it('is the one of its template, in the language of the app, until the board was opened', async () => {
      expect(await board(planning)).toMatchObject({ hasThumbnail: true });
      const draw = async (language: 'en' | 'de') =>
        (
          (await call('GET', `/api/boards/${planning}/thumbnail`, undefined, language)).body as Blob
        ).text();

      expect(await draw('en')).toContain('"Welcome"');
      expect(await draw('de')).toContain('"Ankommen"');

      await call('DELETE', `/api/boards/${planning}/starter-template`);
      expect(await board(planning)).toMatchObject({ hasThumbnail: false });
      expect((await picture(planning)).status).toBe(404);
    });

    it('is the one that was stored when the board was left', async () => {
      const answer = await call(
        'PUT',
        `/api/boards/${planning}/thumbnail`,
        file(PNG, 'image/png', 50),
      );

      expect(answer.status).toBe(204);
      expect(await board(planning)).toMatchObject({
        hasThumbnail: true,
        thumbnailUpdatedAt: '2027-01-02T11:00:00.000Z',
      });
      expect(size((await picture(planning)).body)).toBe(50);
    });

    it.each([
      ['no PNG', file('\xff\xd8\xff', 'image/jpeg'), 415],
      ['no PNG inside', file('GIF89a', 'image/png'), 400],
      ['over 512 KiB', file(PNG, 'image/png', 512 * 1024 + 1), 413],
    ])('is refused when it is %s', async (_, body, status) => {
      expect((await call('PUT', `/api/boards/${planning}/thumbnail`, body)).status).toBe(status);
    });

    it('is missing for a new board', async () => {
      const made = (await call('POST', '/api/boards', { name: 'Mine' })).body as BoardInfo;

      expect(made.hasThumbnail).toBe(false);
      expect((await picture(made.id)).status).toBe(404);
    });
  });

  describe('a duplicate', () => {
    const duplicate = async () =>
      (await call('POST', `/api/boards/${planning}/duplicate`)).body as BoardInfo;

    it('has the content, the images and the picture, and keeps them without its source', async () => {
      documents.contents.set(planning, 'drawn');
      await putImage(planning);
      await call('PUT', `/api/boards/${planning}/thumbnail`, file(PNG, 'image/png', 50));

      const copy = await duplicate();
      await call('DELETE', `/api/boards/${planning}`);

      expect(documents.contents.get(copy.id)).toBe('drawn');
      expect(size((await image(copy.id)).body)).toBe(PNG.length);
      expect(copy.hasThumbnail).toBe(true);
      expect(size((await picture(copy.id)).body)).toBe(50);
    });

    it('is in the list only after its content is stored', async () => {
      let inList = -1;
      vi.spyOn(documents, 'copy').mockImplementation(async () => {
        inList = (await boards()).length;
      });

      await duplicate();

      expect(inList).toBe(4);
      expect(await boards()).toHaveLength(5);
    });

    it('leaves nothing behind when it fails', async () => {
      documents.contents.set(planning, 'drawn');
      const copy = documents.copy.bind(documents);
      vi.spyOn(documents, 'copy').mockImplementation(async (from, to) => {
        await copy(from, to);
        // Another tab deletes the source meanwhile.
        await call('DELETE', `/api/boards/${from}`);
      });

      expect((await call('POST', `/api/boards/${planning}/duplicate`)).status).toBe(404);

      expect(documents.contents.size).toBe(0);
      expect(await boards()).toHaveLength(3);
    });
  });

  it('deletes the content, the images and the picture with the board', async () => {
    documents.contents.set(planning, 'drawn');
    await putImage(planning);
    await call('PUT', `/api/boards/${planning}/thumbnail`, file(PNG, 'image/png'));

    await call('DELETE', `/api/boards/${planning}`);

    expect(documents.contents.size).toBe(0);
    expect(await store.file(`images/${planning}/${IMAGE}`)).toBeNull();
    expect(await store.file(`pictures/${planning}`)).toBeNull();
  });

  it('takes a board off the list before it cuts off who shows it', async () => {
    let status = 0;
    vi.spyOn(documents, 'remove').mockImplementation(async (id) => {
      status = (await call('GET', `/api/boards/${id}`)).status;
    });

    await call('DELETE', `/api/boards/${planning}`);

    expect(status).toBe(404);
  });

  it('gives a token with the time of now', async () => {
    expect(await call('POST', '/api/realtime/token', { boardId: planning })).toMatchObject({
      status: 200,
      body: { serverTime: NOW.getTime(), expiresAt: '2027-01-02T11:01:00.000Z' },
    });
  });

  it('answers what a board page asks for and the demo does not have yet', async () => {
    const body = async (path: string) => (await call('GET', path)).body;

    expect(await body(`/api/boards/${planning}/members`)).toMatchObject([
      { displayName: 'Alex Example', role: 'Owner' },
    ]);
  });

  it.each([
    ['DELETE', '/starter-template'],
    ['PUT', `/files/${IMAGE}`],
    ['GET', `/files/${IMAGE}`],
    ['PUT', '/thumbnail'],
    ['GET', '/thumbnail'],
    ['GET', '/members'],
  ])('answers 404 to %s …%s of a board that does not exist', async (method, rest) => {
    const body = file(PNG, 'image/png');

    expect((await call(method, `/api/boards/${UNKNOWN_ID}${rest}`, body)).status).toBe(404);
  });
});
