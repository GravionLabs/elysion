import { Writable } from 'node:stream';
import type { AddressInfo } from 'node:net';
import { InMemoryDocumentStore } from '../src/persistence/in-memory-document-store.js';
import { SyncClient, startInstance, waitUntil } from './helpers.js';
import { boardUrl } from './ws-token.js';

/**
 * A client that reads slower than its board changes is closed before its output fills the process
 * (docs/specs/realtime.md, "Limits of a connection"). Real sockets: a paused client stops reading from the network.
 */
describe('a client that does not keep up (e2e)', () => {
  const LIMIT = 64 * 1024;
  /** More than the limit plus what the system's buffers of a loopback connection take before anything waits. */
  const UPDATES = 60;
  const UPDATE_BYTES = 512 * 1024;
  const SLOW_ENDS = 'elysion_realtime_connections_closed_total{reason="slow"}';
  let app: Awaited<ReturnType<typeof startInstance>>['app'];
  let url: string;
  let origin: string;
  const logLines: Array<Record<string, unknown>> = [];
  const logs = new Writable({
    write(chunk: Buffer, _encoding, done) {
      for (const line of chunk.toString().split('\n').filter(Boolean)) {
        logLines.push(JSON.parse(line) as Record<string, unknown>);
      }
      done();
    },
  });

  beforeAll(async () => {
    ({ app, url } = await startInstance(
      new InMemoryDocumentStore(),
      {},
      logs,
      undefined,
      undefined,
      { maxBufferedBytes: LIMIT },
    ));
    origin = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  const metric = async (name: string) => {
    const text = await (await fetch(`${origin}/metrics`)).text();
    return Number(
      text
        .split('\n')
        .find((line) => line.startsWith(`${name} `))
        ?.split(' ')[1],
    );
  };

  it('is closed with 1013 and counted, while the others on the board get everything', async () => {
    expect(await metric(SLOW_ENDS)).toBe(0);
    const connect = async (sub: string) => {
      const client = new SyncClient(boardUrl(url, 'slow', { sub }), {
        headers: { 'x-request-id': `request-${sub}` },
      });
      await client.waitForOpen();
      return client;
    };
    const writer = await connect('writer');
    const reader = await connect('reader');
    const slow = await connect('slow');
    writer.doc.getMap('board').set('seed', 'x');
    await waitUntil(() => [reader, slow].every((c) => c.doc.getMap('board').has('seed')));
    slow.pause();

    for (let i = 0; i < UPDATES; i++) {
      // One key, so the board itself stays small. The next one is written when the reader has this one.
      writer.doc.getMap('board').set('value', `${i}:${'x'.repeat(UPDATE_BYTES)}`);
      await waitUntil(() => String(reader.doc.getMap('board').get('value')).startsWith(`${i}:`));
    }

    expect(await metric(SLOW_ENDS)).toBe(1);
    const warnings = logLines.filter(
      (line) => line.message === 'WebSocket connection closed: more output waits than the limit',
    );
    expect(warnings).toEqual([
      expect.objectContaining({
        level: 'warn',
        requestId: 'request-slow',
        closeCode: 1013,
        waitingBytes: expect.any(Number),
      }),
    ]);
    expect(warnings[0]?.waitingBytes).toBeGreaterThan(LIMIT);

    slow.resume();
    expect(await slow.closed).toBe(1013);
    await waitUntil(() => slow.doc.getMap('board').has('seed'));
    writer.close();
    reader.close();
    await Promise.all([writer.closed, reader.closed]);
  }, 30_000);
});
