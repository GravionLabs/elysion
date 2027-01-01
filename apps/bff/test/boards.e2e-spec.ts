import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { TokenVerifier } from '../src/auth/token-verifier.js';
import { FakeBusinessBackend, WELCOME_TEMPLATE_ID } from './fake-business-backend.js';
import { bearer, testVerifier } from './test-auth.js';

describe('Boards (e2e, against a fake business backend)', () => {
  let upstream: FakeBusinessBackend;
  let app: INestApplication;

  beforeEach(async () => {
    upstream = new FakeBusinessBackend();
    await upstream.start();
    process.env.BUSINESS_BACKEND_URL = upstream.url;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(TokenVerifier)
      .useValue(testVerifier())
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    await upstream.stop();
    delete process.env.BUSINESS_BACKEND_URL;
  });

  const server = () => app.getHttpServer();
  let authorization: string;
  beforeEach(async () => {
    authorization = await bearer();
  });
  /** A client that is signed in. */
  const api = () => request.agent(server()).set('Authorization', authorization);

  it('creates a board and answers in the UI shape, including the route that opens it', async () => {
    const { body } = await api().post('/api/boards').send({ name: ' Sprint ' }).expect(201);

    expect(body).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: 'Sprint',
      createdAt: expect.any(String),
      roomId: null,
      path: `/board/${body.id}`,
    });
  });

  it("forwards the caller's access token to the business backend on every call", async () => {
    const created = (await api().post('/api/boards').send({ name: 'Retro' })).body;
    await api().get('/api/boards');
    await api().get(`/api/boards/${created.id}`);
    await api().patch(`/api/boards/${created.id}`).send({ name: 'New' });
    await api().post(`/api/boards/${created.id}/duplicate`);
    await api().delete(`/api/boards/${created.id}`);

    expect(upstream.authorizations).toHaveLength(6);
    expect(new Set(upstream.authorizations)).toEqual(new Set([authorization]));
  });

  it('does not call the backend at all without a token', async () => {
    await request(server()).get('/api/boards').expect(401);
    await request(server()).post('/api/boards').send({ name: 'x' }).expect(401);

    expect(upstream.requests).toBe(0);
  });

  it('passes the time of the last save on, in the list and for one board', async () => {
    const created = (await api().post('/api/boards').send({ name: 'Retro' })).body;
    upstream.boards.get(created.id)!.contentUpdatedAt = '2026-10-07T08:00:00+00:00';

    const list = await api().get('/api/boards').expect(200);
    const one = await api().get(`/api/boards/${created.id}`).expect(200);

    expect(list.body[0].contentUpdatedAt).toBe('2026-10-07T08:00:00+00:00');
    expect(one.body.contentUpdatedAt).toBe('2026-10-07T08:00:00+00:00');
  });

  it('passes the search on, and the opening and the star', async () => {
    const created = (await api().post('/api/boards').send({ name: 'Retro' })).body;

    await api().get('/api/boards?query=%20ret%20').expect(200);
    expect(upstream.lastStateRequest?.path).toBe('/boards?query=ret');

    await api().post(`/api/boards/${created.id}/open`).expect(204);
    expect(upstream.lastStateRequest).toEqual({
      method: 'POST',
      path: `/boards/${created.id}/open`,
    });
    await api().put(`/api/boards/${created.id}/favorite`).expect(204);
    expect(upstream.lastStateRequest?.method).toBe('PUT');
    await api().delete(`/api/boards/${created.id}/favorite`).expect(204);
    expect(upstream.lastStateRequest?.method).toBe('DELETE');
    await api().put(`/api/boards/${randomUUID()}/favorite`).expect(404);
    await api().put('/api/boards/not-a-uuid/favorite').expect(404);
  });

  it('duplicates a board and answers in the UI shape with the route of the copy', async () => {
    const source = (await api().post('/api/boards').send({ name: 'Retro' })).body;

    const { body } = await api().post(`/api/boards/${source.id}/duplicate`).expect(201);

    expect(body).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: 'Retro (copy)',
      createdAt: expect.any(String),
      roomId: null,
      path: `/board/${body.id}`,
    });
    expect(body.id).not.toBe(source.id);
  });

  it('answers 404 when duplicating an unknown board, without asking the backend for a bad id', async () => {
    await api().post(`/api/boards/${randomUUID()}/duplicate`).expect(404);

    const before = upstream.requests;
    await api().post('/api/boards/not-a-uuid/duplicate').expect(404);
    expect(upstream.requests).toBe(before);
  });

  it('makes the sample board once, in the language asked for, and answers 204 after that (#960)', async () => {
    const { body } = await api().post('/api/boards/sample').send({ language: 'de' }).expect(201);

    expect(body).toMatchObject({
      name: 'Willkommen bei Elysion',
      starterTemplateId: WELCOME_TEMPLATE_ID,
      path: `/board/${body.id}`,
    });
    expect(upstream.lastSampleRequest).toEqual({ language: 'de' });
    await api().post('/api/boards/sample').send({ language: 'en' }).expect(204);
  });

  it('passes only en or de on as the language of the sample board', async () => {
    await api().post('/api/boards/sample').send({ language: 'xx' }).expect(201);
    expect(upstream.lastSampleRequest).toEqual({ language: 'en' });
    await api().post('/api/boards/sample').expect(204);
    expect(upstream.lastSampleRequest).toEqual({ language: 'en' });
  });

  it('hands the starter template out once and then answers 204', async () => {
    const sample = (await api().post('/api/boards/sample').send({ language: 'en' })).body;

    const taken = await api().delete(`/api/boards/${sample.id}/starter-template`).expect(200);
    expect(taken.body).toEqual({ templateId: WELCOME_TEMPLATE_ID });
    await api().delete(`/api/boards/${sample.id}/starter-template`).expect(204);
    await api().delete(`/api/boards/${randomUUID()}/starter-template`).expect(404);
    const before = upstream.requests;
    await api().delete('/api/boards/not-a-uuid/starter-template').expect(404);
    expect(upstream.requests).toBe(before);
  });

  it('lists, reads, renames and deletes', async () => {
    const first = (await api().post('/api/boards').send({ name: 'One' })).body;
    const second = (await api().post('/api/boards').send({ name: 'Two' })).body;

    const list = await api().get('/api/boards').expect(200);
    expect(list.body.map((b: { name: string }) => b.name)).toEqual(['Two', 'One']);

    await api()
      .get(`/api/boards/${first.id}`)
      .expect(200)
      .expect((r) => {
        expect(r.body.name).toBe('One');
      });

    const renamed = await api().patch(`/api/boards/${first.id}`).send({ name: 'Uno' }).expect(200);
    expect(renamed.body).toMatchObject({ id: first.id, name: 'Uno', path: `/board/${first.id}` });

    await api().delete(`/api/boards/${second.id}`).expect(204);
    await api().get(`/api/boards/${second.id}`).expect(404);
  });

  it('answers 404 for an unknown board', async () => {
    await api().get('/api/boards/0197a8d2-1c3e-7a10-8000-000000000001').expect(404);
  });

  it('answers 404 for an id that is not a UUID without calling the backend', async () => {
    await api().get('/api/boards/not-a-uuid').expect(404);
    await api().patch('/api/boards/not-a-uuid').send({ name: 'x' }).expect(404);
    await api().delete('/api/boards/not-a-uuid').expect(404);

    expect(upstream.requests).toBe(0);
  });

  it('accepts version 7 UUIDs, which is what the business backend generates', async () => {
    await api().get('/api/boards/01a109a8-cb51-7223-9988-b7c7d725080c').expect(404);

    expect(upstream.requests).toBe(1);
  });

  it("passes the backend's name validation through as 400", async () => {
    const { body } = await api().post('/api/boards').send({ name: '   ' }).expect(400);

    expect(body.message).toContain('between 1 and 120');
  });

  it('rejects a body without a string name as 400 without calling the backend', async () => {
    await api().post('/api/boards').send({}).expect(400);
    await api().post('/api/boards').send({ name: 42 }).expect(400);

    expect(upstream.requests).toBe(0);
  });

  it('answers 502 when the business backend is down', async () => {
    upstream.becomeUnreachable();

    const { body } = await api().get('/api/boards').expect(502);

    expect(body.message).toContain('not reachable');
  });

  describe('GET /api/boards/:id/membership/me', () => {
    const BOARD = '0197a8d2-1c3e-7a10-8000-000000000001';

    it.each([
      ['Owner', 'owner'],
      ['Editor', 'editor'],
      ['Viewer', 'viewer'],
    ])("tells a %s to the shell as %s, with the caller's token", async (backendRole, role) => {
      upstream.roles.set(BOARD, backendRole);

      const { body } = await api().get(`/api/boards/${BOARD}/membership/me`).expect(200);

      expect(body).toEqual({ boardId: BOARD, role });
      expect(upstream.authorizations.at(-1)).toBe(authorization);
    });

    it("answers the caller's user id of the business backend with the role", async () => {
      upstream.roles.set(BOARD, 'Editor');
      upstream.membershipUserId = '0197a8d2-1c3e-7a10-8000-0000000000aa';

      const { body } = await api().get(`/api/boards/${BOARD}/membership/me`).expect(200);

      expect(body).toEqual({
        boardId: BOARD,
        role: 'editor',
        userId: '0197a8d2-1c3e-7a10-8000-0000000000aa',
      });
    });

    it('is 404 without a role, as for every board route', async () => {
      await api().get(`/api/boards/${BOARD}/membership/me`).expect(404);
    });

    it('is 404 for an id that is not a UUID, without asking the backend', async () => {
      await api().get('/api/boards/not-a-uuid/membership/me').expect(404);

      expect(upstream.requests).toBe(0);
    });

    it('is 401 without a token', async () => {
      await request(server()).get(`/api/boards/${BOARD}/membership/me`).expect(401);
    });

    it('is 502 when the backend fails', async () => {
      upstream.membershipStatus = 500;

      await api().get(`/api/boards/${BOARD}/membership/me`).expect(502);
    });
  });
});
