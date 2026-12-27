import { Writable } from 'node:stream';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { LOG_STREAM } from '../src/logging/logging.module.js';
import { FakeBusinessBackend } from './fake-business-backend.js';

describe('Readiness (e2e)', () => {
  let upstream: FakeBusinessBackend;
  let app: INestApplication;

  beforeEach(async () => {
    upstream = new FakeBusinessBackend();
    await upstream.start();
    process.env.BUSINESS_BACKEND_URL = upstream.url;
  });

  let log: string;

  const start = async () => {
    log = '';
    const stream = new Writable({
      write(chunk, _encoding, done) {
        log += String(chunk);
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
    delete process.env.BUSINESS_BACKEND_URL;
  });

  it('is ready without a token while the business backend can be reached', async () => {
    await start();
    await request(app.getHttpServer()).get('/health/ready').expect(200).expect({ status: 'ok' });
    // Probes run every few seconds: their request line is `debug`, below the default level.
    expect(log).not.toContain('/health/ready');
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
