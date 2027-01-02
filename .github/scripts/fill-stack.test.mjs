// What `scripts/fill-stack.mjs verify` reports when the image of a restored stack differs (#1236), against a stand-in for
// the stack that answers with one empty board.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';

const script = fileURLToPath(new URL('../../scripts/fill-stack.mjs', import.meta.url));
const scene = JSON.stringify({ elements: [] });
const manifest = {
  user: 'dev1',
  rooms: [],
  boards: [{ id: 'b1', name: 'Board', roomId: null, elements: {} }],
  file: {
    boardId: 'b1',
    id: 'f1',
    contentType: 'image/png',
    base64: Buffer.from('png').toString('base64'),
  },
  version: { boardId: 'b1', id: 'v1', elements: {} },
  voting: { boardId: 'b1', name: 'Vote', status: 'open', myVotes: 0, myElementVotes: {} },
  template: { id: 't1', name: 'Mine', scene },
};

describe('fill-stack verify', () => {
  let image;
  let dir;
  let server;

  const answers = {
    '/realms/elysion/protocol/openid-connect/token': { access_token: 'x' },
    '/api/rooms': [],
    '/api/boards': manifest.boards,
    '/api/realtime/token': { token: 'x' },
    '/api/boards/b1/voting': manifest.voting,
    '/api/templates': [manifest.template, { id: 't2', name: 'Welcome to Elysion' }],
    '/api/templates/t1': manifest.template,
  };

  before(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'fill-stack-'));
    writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    server = createServer((request, response) => {
      if (request.url === '/api/boards/b1/files/f1') {
        response.writeHead(200, { 'content-type': image.type }).end(image.bytes);
      } else if (request.url === '/api/boards/b1/snapshots/v1/document') {
        response.end(Buffer.from(Y.encodeStateAsUpdate(new Y.Doc())));
      } else if (request.url in answers) {
        response.end(JSON.stringify(answers[request.url]));
      } else {
        response.writeHead(404).end();
      }
    });
    // The realtime service: whatever is asked, the answer is the state of an empty document (sync step 2).
    new WebSocketServer({ server }).on('connection', (socket) => {
      socket.on('message', (data) => {
        const decoder = decoding.createDecoder(new Uint8Array(data));
        decoding.readVarUint(decoder);
        if (decoding.readVarUint(decoder) !== 0) return;
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, 0);
        encoding.writeVarUint(encoder, 1);
        encoding.writeVarUint8Array(encoder, Y.encodeStateAsUpdate(new Y.Doc()));
        socket.send(encoding.toUint8Array(encoder));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  });

  after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  async function verify(stored, ...flags) {
    image = stored;
    const url = `http://127.0.0.1:${server.address().port}`;
    const child = spawn(
      process.execPath,
      [script, 'verify', path.join(dir, 'manifest.json'), ...flags],
      {
        env: { ...process.env, APP: url, KEYCLOAK: url },
        timeout: 30000,
      },
    );
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (out += chunk));
    const status = await new Promise((resolve) => child.on('close', resolve));
    return { status, out };
  }

  it('passes when the image has its bytes and its content type', async () => {
    const { status, out } = await verify({ type: 'image/png', bytes: 'png' });

    assert.equal(status, 0, out);
    assert.match(out, /ok {2}the image has its bytes and its content type/);
  });

  it('fails on a lost content type only after everything else was compared', async () => {
    const { status, out } = await verify({ type: 'application/octet-stream', bytes: 'png' });

    assert.equal(status, 1, out);
    assert.match(out, /ok {2}the version has the elements/);
    assert.match(out, /ok {2}the voting has its name/);
    assert.match(out, /ok {2}the template has its scene/);
    assert.match(out, /FAILED: the image of "Board" is application\/octet-stream, not image\/png/);
  });

  it('names other bytes even when the content type is lost too', async () => {
    const { status, out } = await verify({ type: 'application/octet-stream', bytes: 'gif' });

    assert.equal(status, 1, out);
    assert.match(out, /FAILED: the image of "Board" has other bytes/);
  });

  const allow = '--allow-lost-content-type';

  it('prints a lost content type as a note naming #1254 when it is allowed', async () => {
    const { status, out } = await verify({ type: 'application/octet-stream', bytes: 'png' }, allow);

    assert.equal(status, 0, out);
    assert.match(out, /note {2}the image of "Board" is application\/octet-stream.*#1254/);
  });

  it('fails on other bytes although a lost content type is allowed', async () => {
    const { status, out } = await verify({ type: 'application/octet-stream', bytes: 'gif' }, allow);

    assert.equal(status, 1, out);
    assert.match(out, /FAILED: the image of "Board" has other bytes/);
  });

  it('fails on any other content type although a lost one is allowed', async () => {
    const { status, out } = await verify({ type: 'text/html', bytes: 'png' }, allow);

    assert.equal(status, 1, out);
    assert.match(out, /FAILED: the image of "Board" is text\/html, not image\/png/);
  });
});
