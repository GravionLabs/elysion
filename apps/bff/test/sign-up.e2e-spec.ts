import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { LOG_STREAM } from '../src/logging/logging.module.js';
import { FakeBusinessBackend } from './fake-business-backend.js';

/** Keycloak's token endpoint and its Admin API's `POST /users`, as far as the BFF uses them. */
class FakeKeycloak {
  private server: Server | undefined;
  url = '';
  createAnswer = 201;
  readonly tokenRequests: string[] = [];
  readonly created: { authorization: string; body: Record<string, unknown> }[] = [];

  async start(): Promise<void> {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const parts: Buffer[] = [];
    for await (const chunk of req) parts.push(chunk as Buffer);
    const text = Buffer.concat(parts).toString();
    if (req.url === '/realms/elysion/protocol/openid-connect/token') {
      this.tokenRequests.push(text);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'service-token', expires_in: 300 }));
      return;
    }
    if (req.url === '/admin/realms/elysion/users' && req.method === 'POST') {
      this.created.push({
        authorization: req.headers.authorization ?? '',
        body: JSON.parse(text) as Record<string, unknown>,
      });
      res.writeHead(this.createAnswer, { 'content-type': 'application/json' });
      res.end(this.createAnswer === 409 ? '{"errorMessage":"User exists with same email"}' : '');
      return;
    }
    res.writeHead(404);
    res.end();
  }
}

describe('Sign-up from an invitation link (e2e, ADR 0035)', () => {
  let upstream: FakeBusinessBackend;
  let keycloak: FakeKeycloak;
  let app: INestApplication;
  let raw: string[];
  const invitation = 'Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo'.slice(0, 43);
  const PASSWORD = 'correct horse battery';
  const person = {
    invitation,
    email: ' Neu@Example.com ',
    firstName: 'Nora',
    lastName: 'Neu',
    password: PASSWORD,
  };

  const start = async (withKeycloak: boolean) => {
    raw = [];
    upstream = new FakeBusinessBackend();
    await upstream.start();
    keycloak = new FakeKeycloak();
    await keycloak.start();
    process.env.BUSINESS_BACKEND_URL = upstream.url;
    if (withKeycloak) {
      process.env.KEYCLOAK_URL = keycloak.url;
      process.env.KEYCLOAK_CLIENT_SECRET = 'the-bff-secret';
    }
    const stream = new Writable({
      write(chunk, _encoding, done) {
        raw.push(String(chunk));
        done();
      },
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(LOG_STREAM)
      .useValue(stream)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  };

  afterEach(async () => {
    await app.close();
    await upstream.stop();
    await keycloak.stop();
    delete process.env.BUSINESS_BACKEND_URL;
    delete process.env.KEYCLOAK_URL;
    delete process.env.KEYCLOAK_CLIENT_SECRET;
  });

  const signUp = (body: object) => request(app.getHttpServer()).post('/api/sign-up').send(body);

  describe('with Keycloak configured', () => {
    beforeEach(() => start(true));

    it('needs no token, reserves an account of the link and creates the person at Keycloak', async () => {
      upstream.invitationAnswer = { status: 204 };

      const response = await signUp(person);

      expect(response.status).toBe(201);
      expect(response.body).toEqual({ email: 'neu@example.com' });
      expect(upstream.lastInvitationRequest).toEqual({
        method: 'POST',
        path: `/invitations/${invitation}/sign-ups`,
        body: null,
      });
      expect(keycloak.tokenRequests[0]).toContain('grant_type=client_credentials');
      expect(keycloak.tokenRequests[0]).toContain('client_id=elysion-bff');
      expect(keycloak.created).toEqual([
        {
          authorization: 'Bearer service-token',
          body: {
            username: 'neu@example.com',
            email: 'neu@example.com',
            firstName: 'Nora',
            lastName: 'Neu',
            enabled: true,
            emailVerified: false,
            credentials: [{ type: 'password', value: PASSWORD, temporary: false }],
          },
        },
      ]);
      // Neither the password nor the link is in any log line.
      expect(raw.join('')).not.toContain(PASSWORD);
      expect(raw.join('')).not.toContain(invitation);
    });

    it.each([
      [404, 404],
      [410, 410],
    ])('creates nobody when the backend answers %i for the link', async (backendStatus, status) => {
      upstream.invitationAnswer = { status: backendStatus };

      expect((await signUp(person)).status).toBe(status);
      expect(keycloak.created).toEqual([]);
    });

    it('gives the reservation back and says "sign in" for an address that has an account (also a deactivated one)', async () => {
      upstream.invitationAnswer = { status: 204 };
      keycloak.createAnswer = 409;

      const response = await signUp(person);

      expect(response.status).toBe(409);
      expect(response.body.code).toBe('account-exists');
      expect(upstream.lastInvitationRequest).toMatchObject({
        method: 'DELETE',
        path: `/invitations/${invitation}/sign-ups`,
      });
    });

    it('gives the reservation back when Keycloak refuses the password', async () => {
      upstream.invitationAnswer = { status: 204 };
      keycloak.createAnswer = 400;

      expect((await signUp(person)).status).toBe(400);
      expect(upstream.lastInvitationRequest?.method).toBe('DELETE');
    });

    it('refuses a token that cannot be one and a short password without asking anybody', async () => {
      expect((await signUp({ ...person, invitation: 'short' })).status).toBe(404);
      const response = await signUp({ ...person, password: 'short' });
      expect(response.status).toBe(400);
      expect(JSON.stringify(response.body)).not.toContain('short"');
      expect(upstream.lastInvitationRequest).toBeNull();
      expect(keycloak.created).toEqual([]);
    });
  });

  describe('without Keycloak configured', () => {
    beforeEach(() => start(false));

    it('answers 503 and reserves nothing', async () => {
      expect((await signUp(person)).status).toBe(503);
      expect(upstream.lastInvitationRequest).toBeNull();
    });
  });
});
