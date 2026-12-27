import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeBusinessBackend } from './fake-business-backend.js';

/** Binds a second server to the port and closes it again; rejects when the port is taken. */
async function listenOn(port: number): Promise<void> {
  const server = createServer();
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  server.close();
  await once(server, 'close');
}

describe('FakeBusinessBackend', () => {
  let upstream: FakeBusinessBackend;
  let port: number;

  beforeEach(async () => {
    upstream = new FakeBusinessBackend();
    await upstream.start();
    port = Number(new URL(upstream.url).port);
  });

  afterEach(async () => {
    await upstream.stop();
  });

  it('fails every request and keeps its port while it is unreachable', async () => {
    await expect(fetch(`${upstream.url}/health`).then((r) => r.text())).resolves.toBe('ok');

    upstream.becomeUnreachable();

    await expect(fetch(`${upstream.url}/health`)).rejects.toThrow('fetch failed');
    await expect(fetch(`${upstream.url}/health`)).rejects.toThrow('fetch failed');
    await expect(listenOn(port)).rejects.toMatchObject({ code: 'EADDRINUSE' });
  });

  it('cuts a connection that was open before it became unreachable', async () => {
    const socket = connect(port, '127.0.0.1');
    socket.on('error', () => {});
    socket.resume();
    await once(socket, 'connect');
    // A request on the connection shows that the server has accepted it.
    socket.write('GET /health HTTP/1.1\r\nHost: fake\r\n\r\n');
    await once(socket, 'data');
    const closed = once(socket, 'close');

    upstream.becomeUnreachable();

    await expect(closed).resolves.toBeDefined();
  });

  it('frees its port when it is stopped', async () => {
    upstream.becomeUnreachable();

    await upstream.stop();

    await expect(listenOn(port)).resolves.toBeUndefined();
  });
});
