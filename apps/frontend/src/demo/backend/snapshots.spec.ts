import type { BoardInfo } from '../../app/board/board-api';
import type { BoardSnapshotInfo } from '../../app/board/canvas-element';
import { MemoryStore } from '../store/memory-store';
import { handle } from './handle';
import { firstVisit } from './seed';
import { MemoryDocuments, testServices } from './testing';

const NOW = new Date('2027-01-02T11:00:00.000Z');
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

describe('versions in the demo backend', () => {
  let store: MemoryStore;
  let documents: MemoryDocuments;
  let board: string;

  const call = (method: string, path: string, body?: unknown) =>
    handle({ method, path: `/api/boards${path}`, body }, testServices(store, { documents }), NOW);
  const versions = async (id = board) =>
    (await call('GET', `/${id}/snapshots`)).body as BoardSnapshotInfo[];
  const save = async (name?: string) =>
    (await call('POST', `/${board}/snapshots`, name === undefined ? {} : { name }))
      .body as BoardSnapshotInfo;
  const restore = (id: string) => call('POST', `/${board}/snapshots/${id}/restore`, {});
  const openAsNew = (id: string) => call('POST', `/${board}/snapshots/${id}/copy`, {});
  const contentOf = async (id: string) => {
    const { status, body } = await call('GET', `/${board}/snapshots/${id}/document`);
    return status === 200 ? new TextDecoder().decode(body as ArrayBuffer) : status;
  };
  /** Puts versions on the board that are only in the list. */
  const fill = (count: number, kind: BoardSnapshotInfo['kind']) =>
    store.transaction('write', ({ snapshots }) => {
      const info = { kind, name: null, author: null, createdAt: '', sizeBytes: 1 };
      snapshots[board] = Array.from({ length: count }, (_, i) => ({
        ...info,
        id: `${kind}-${i}`,
        elementCount: null,
      }));
    });

  beforeEach(async () => {
    store = new MemoryStore(() => firstVisit(NOW));
    documents = new MemoryDocuments();
    board = ((await call('GET', '')).body as BoardInfo[]).find(
      ({ name }) => name === 'Sprint planning',
    )!.id;
    documents.contents.set(board, 'first');
  });

  it('saves the board with and without a name, and lists the newest first with its content', async () => {
    const answer = await call('POST', `/${board}/snapshots`, { name: '  Kickoff ' });
    documents.contents.set(board, 'second');
    await save();

    expect(answer).toEqual({
      status: 201,
      body: {
        id: expect.any(String) as string,
        kind: 'Manual',
        name: 'Kickoff',
        author: 'Alex Example',
        createdAt: '2027-01-02T11:00:00.000Z',
        sizeBytes: 5,
        elementCount: null,
      },
    });
    const listed = await versions();
    expect(listed.map(({ name }) => name)).toEqual([null, 'Kickoff']);
    expect(await Promise.all(listed.map(({ id }) => contentOf(id)))).toEqual(['second', 'first']);
  });

  it('refuses a name of 121 characters', async () => {
    const name = 'x'.repeat(121);
    const { id } = await save('x'.repeat(120));

    expect((await call('POST', `/${board}/snapshots`, { name })).status).toBe(400);
    expect((await call('PATCH', `/${board}/snapshots/${id}`, { name })).status).toBe(400);
    expect((await versions()).map((version) => version.name)).toEqual(['x'.repeat(120)]);
  });

  it('refuses to save a board that has nothing stored', async () => {
    documents.contents.clear();

    expect((await call('POST', `/${board}/snapshots`, {})).status).toBe(409);
  });

  it('keeps 100 saved versions, also when two tabs save together', async () => {
    await fill(99, 'Manual');

    const answers = await Promise.all([1, 2].map(() => call('POST', `/${board}/snapshots`, {})));

    expect(answers.map(({ status }) => status)).toEqual([201, 409]);
    expect(await versions()).toHaveLength(100);
  });

  it('renames a saved version, but not to nothing and not one from before a restore', async () => {
    const { id } = await save('Old');
    const rename = (version: string, name: string) =>
      call('PATCH', `/${board}/snapshots/${version}`, { name });

    expect(await rename(id, ' New ')).toMatchObject({ status: 200, body: { id, name: 'New' } });
    expect((await rename(id, ' ')).status).toBe(400);
    expect((await versions())[0].name).toBe('New');

    await restore(id);
    expect((await rename((await versions())[0].id, 'Mine')).status).toBe(409);
  });

  it('deletes a version with its content', async () => {
    const { id } = await save();

    expect((await call('DELETE', `/${board}/snapshots/${id}`)).status).toBe(204);

    expect(await versions()).toEqual([]);
    expect(await store.file(`snapshots/${board}/${id}`)).toBeNull();
  });

  describe('restoring', () => {
    it('puts the version on the board, and restoring "Before restore" undoes it', async () => {
      const { id } = await save();
      documents.contents.set(board, 'second');

      const { status, body } = await restore(id);

      expect(status).toBe(200);
      expect(documents.contents.get(board)).toBe('first');
      const { before } = body as { before: BoardSnapshotInfo };
      expect(before).toMatchObject({
        kind: 'BeforeRestore',
        name: 'Before restore',
        author: null,
      });
      expect((await versions())[0]).toEqual(before);

      await restore(before.id);
      expect(documents.contents.get(board)).toBe('second');
    });

    it('leaves the board as it is when "Before restore" cannot be stored', async () => {
      const { id } = await save();
      documents.contents.set(board, 'second');
      const transaction = store.transaction.bind(store);
      vi.spyOn(store, 'transaction').mockImplementation((mode, work) =>
        mode === 'write' ? Promise.reject(new Error('full')) : transaction(mode, work),
      );

      await expect(restore(id)).rejects.toThrow('full');

      expect(documents.contents.get(board)).toBe('second');
    });

    it('stores "Before restore" before it changes the board', async () => {
      const { id } = await save();
      let newest: string | undefined;
      vi.spyOn(documents, 'restore').mockImplementation(async () => {
        newest = (await versions())[0].kind;
      });

      await restore(id);

      expect(newest).toBe('BeforeRestore');
    });

    it('keeps the 50 newest "Before restore" versions', async () => {
      await fill(50, 'BeforeRestore');
      const { id } = await save();

      await restore(id);

      const listed = await versions();
      expect(listed.filter(({ kind }) => kind === 'BeforeRestore')).toHaveLength(50);
      expect(listed.some((version) => version.id === 'BeforeRestore-49')).toBe(false);
      expect(listed.some((version) => version.id === id)).toBe(true);
    });
  });

  describe('opening a version as a new board', () => {
    it('makes a board with its content and the images of the board', async () => {
      const image = new Blob([bytesOf('\x89PNG\r\n\x1a\n')], {
        type: 'image/png',
      });
      await call('PUT', `/${board}/files/a1b2c3d4e5`, image);
      const { id } = await save('Kickoff');
      documents.contents.set(board, 'second');

      const { status, body } = await openAsNew(id);

      const made = body as BoardInfo;
      expect(status).toBe(201);
      expect(made).toMatchObject({
        name: 'Sprint planning (Kickoff)',
        path: `/board/${made.id}`,
        starterTemplateId: null,
        hasThumbnail: false,
      });
      expect(documents.contents.get(made.id)).toBe('first');
      expect((await call('GET', `/${made.id}/files/a1b2c3d4e5`)).status).toBe(200);
      expect(await versions(made.id)).toEqual([]);
      expect((await call('GET', `/${made.id}`)).status).toBe(200);
    });

    it('calls it after the time of a version without a name', async () => {
      const { body } = await openAsNew((await save()).id);

      expect((body as BoardInfo).name).toBe('Sprint planning (2027-01-02 11:00 UTC)');
    });

    it('cuts the name of the version at 60 characters and the one of the board to what is left of 120', async () => {
      await call('PATCH', `/${board}`, { name: 'b'.repeat(120) });
      const { body } = await openAsNew((await save('v'.repeat(61))).id);

      expect((body as BoardInfo).name).toBe(`${'b'.repeat(57)} (${'v'.repeat(60)})`);
    });
  });

  it('stays with its board: a copy has none, and they go when the board is deleted', async () => {
    const { id } = await save();

    const copy = (await call('POST', `/${board}/duplicate`)).body as BoardInfo;
    expect(await versions(copy.id)).toEqual([]);

    await call('DELETE', `/${board}`);
    expect(await store.transaction('read', ({ snapshots }) => Object.keys(snapshots))).toEqual([]);
    expect(await store.file(`snapshots/${board}/${id}`)).toBeNull();
  });

  it('answers 410 when the content of a version is missing, and changes nothing', async () => {
    await fill(1, 'Manual');

    expect(await contentOf('Manual-0')).toBe(410);
    expect((await restore('Manual-0')).status).toBe(410);
    expect((await openAsNew('Manual-0')).status).toBe(410);
    expect(await versions()).toHaveLength(1);
  });

  it.each([
    ['PATCH', ''],
    ['DELETE', ''],
    ['GET', '/document'],
    ['POST', '/restore'],
    ['POST', '/copy'],
  ])('answers 404 to %s …%s of a version or board that does not exist', async (method, rest) => {
    const { id } = await save();

    for (const path of [`/${board}/snapshots/${UNKNOWN_ID}`, `/${UNKNOWN_ID}/snapshots/${id}`]) {
      expect((await call(method, path + rest, { name: 'x' })).status).toBe(404);
    }
  });

  it('answers 404 to listing and saving for a board that does not exist', async () => {
    expect((await call('GET', `/${UNKNOWN_ID}/snapshots`)).status).toBe(404);
    expect((await call('POST', `/${UNKNOWN_ID}/snapshots`, {})).status).toBe(404);
  });
});

const bytesOf = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));
