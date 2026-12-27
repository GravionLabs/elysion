import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { INestApplication } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import { Test } from '@nestjs/testing';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { REDIS_PUB_CLIENT, REDIS_SUB_CLIENT } from '../src/redis/redis.provider.js';

describe('Readiness (e2e)', () => {
  let backend: Server;
  let backendUrl: string;
  let app: INestApplication;
  const before = { ...process.env };

  beforeEach(async () => {
    backend = createServer((_request, response) => response.end('ok'));
    await new Promise<void>((resolve) => backend.listen(0, '127.0.0.1', resolve));
    backendUrl = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`;
    // Port 1 on the loopback: nothing listens there. Valkey is out for every test here.
    process.env.REDIS_URL = 'redis://127.0.0.1:1';
  });

  const start = async (url: string) => {
    process.env.BUSINESS_BACKEND_URL = url;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useWebSocketAdapter(new WsAdapter(app));
    await app.init();
  };

  afterEach(async () => {
    // Without Valkey the clients would keep reconnecting after the test.
    for (const client of [REDIS_PUB_CLIENT, REDIS_SUB_CLIENT]) app.get<Redis>(client).disconnect();
    await app.close();
    await new Promise((resolve) => backend.close(resolve));
    process.env = { ...before };
  });

  it('stays ready without Valkey: rooms keep working on their own', async () => {
    await start(backendUrl);
    // The outage is real: the service's own client cannot talk to Valkey.
    const valkey = app.get<Redis>(REDIS_PUB_CLIENT);
    await expect(valkey.connect()).rejects.toThrow();
    expect(valkey.status).not.toBe('ready');
    await request(app.getHttpServer()).get('/health/ready').expect(200).expect({ status: 'ok' });
  });

  it('is not ready, but alive, when the business backend cannot be reached', async () => {
    await start('http://127.0.0.1:1');
    await request(app.getHttpServer())
      .get('/health/ready')
      .expect(503)
      .expect({ status: 'unavailable' });
    await request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok' });
  });
});
