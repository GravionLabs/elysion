import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, it } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { FakeBusinessBackend } from './fake-business-backend.js';

describe('Readiness (e2e)', () => {
  let upstream: FakeBusinessBackend;
  let app: INestApplication;

  beforeEach(async () => {
    upstream = new FakeBusinessBackend();
    await upstream.start();
    process.env.BUSINESS_BACKEND_URL = upstream.url;
  });

  const start = async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  };

  afterEach(async () => {
    await app.close();
    await upstream.stop();
    delete process.env.BUSINESS_BACKEND_URL;
  });

  it('is ready without a token while the business backend can be reached', async () => {
    await start();
    await request(app.getHttpServer()).get('/health/ready').expect(200).expect({ status: 'ok' });
  });

  it('is not ready, but alive, when the business backend cannot be reached', async () => {
    process.env.BUSINESS_BACKEND_URL = 'http://127.0.0.1:1';
    await start();
    await request(app.getHttpServer())
      .get('/health/ready')
      .expect(503)
      .expect({ status: 'unavailable' });
    await request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok' });
  });
});
