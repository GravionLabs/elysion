// The mixtures of `scripts/side-by-side.mjs`, the refusal of `scripts/side-by-side.sh` to touch a stack with data, and what
// its checks need of `scripts/stack-client.mjs` (#1227), against a stand-in for the stack.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import { MIXTURES } from '../../scripts/side-by-side.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const SERVICES = ['bff', 'business-backend', 'frontend', 'realtime'];

describe('the mixtures of a rolling update', () => {
  const versionsOf = ({ services }) => SERVICES.map((name) => services[name]);

  it('name a version for every service', () => {
    for (const mixture of MIXTURES) {
      for (const version of versionsOf(mixture)) assert.match(version, /^(old|new)$/, mixture.id);
    }
  });

  it('go both ways: the backend ahead of the others, and behind them', () => {
    const has = (backend, others) =>
      MIXTURES.some(
        ({ services }) =>
          services['business-backend'] === backend &&
          services.bff === others &&
          services.realtime === others &&
          !services['realtime-next'],
      );

    assert.ok(has('new', 'old'), 'new backend, old BFF and realtime');
    assert.ok(has('old', 'new'), 'old backend, new BFF and realtime');
    // The old backend runs on a database the new one has migrated only when the new one came first.
    const first = (version) =>
      MIXTURES.findIndex(({ services }) => services['business-backend'] === version);
    assert.ok(first('new') < first('old'));
  });

  it('have one realtime service of each release at once, with the old BFF', () => {
    const two = MIXTURES.filter(({ services }) => services['realtime-next']);

    assert.equal(two.length, 1);
    assert.deepEqual(
      [two[0].services.realtime, two[0].services['realtime-next'], two[0].services.bff],
      ['old', 'new', 'old'],
    );
  });

  it('are listed for the script with the image tag of each service', () => {
    const { stdout, status } = spawnSync(
      process.execPath,
      [path.join(root, 'scripts/side-by-side.mjs'), 'mixtures', '0.5.0'],
      { encoding: 'utf8' },
    );

    assert.equal(status, 0);
    assert.deepEqual(
      stdout
        .trim()
        .split('\n')
        .map((line) => line.split('\t').slice(0, -1)),
      [
        ['new-backend', '0.5.0', '0.5.0', 'candidate', '0.5.0', '-'],
        ['old-backend', 'candidate', 'candidate', '0.5.0', 'candidate', '-'],
        ['two-realtimes', '0.5.0', '0.5.0', 'candidate', '0.5.0', 'candidate'],
      ],
    );
  });
});

describe('side-by-side.sh', () => {
  let dir;
  let calls;

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'side-by-side-'));
    calls = path.join(dir, 'calls');
    // A docker that has one volume of the project and records every call other than the listing of volumes.
    writeFileSync(
      path.join(dir, 'docker'),
      `#!/bin/sh\nif [ "$1 $2" = "volume ls" ]; then echo elysion_postgres-data; else echo "$*" >>"${calls}"; fi\n`,
    );
    chmodSync(path.join(dir, 'docker'), 0o755);
  });

  after(() => rmSync(dir, { recursive: true, force: true }));

  const run = (bin, ...args) =>
    spawnSync('bash', [path.join(root, 'scripts/side-by-side.sh'), ...args], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
      timeout: 30000,
    });

  it('stops before it touches anything when the project has volumes', () => {
    const { status, stderr } = run(dir, '0.5.0');

    assert.equal(status, 1, stderr);
    assert.match(stderr, /already has volumes[\s\S]*elysion_postgres-data[\s\S]*--force/);
    assert.equal(existsSync(calls), false);
  });

  it('fails at the first mixture that does not work, names it and leaves the stack up', () => {
    const bin = mkdtempSync(path.join(dir, 'broken-'));
    const record = path.join(bin, 'calls');
    // Every check works, except those of the calls of the backend.
    const fakes = {
      docker: `echo "$*" >>"${record}"`,
      node: `case "$2" in mixtures) exec "${process.execPath}" "$@" ;; calls) exit 1 ;; esac`,
    };
    for (const [name, body] of Object.entries(fakes)) {
      writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`);
      chmodSync(path.join(bin, name), 0o755);
    }

    const { status, stdout, stderr } = run(bin, '0.5.0');

    assert.equal(status, 1, stderr);
    assert.match(stderr, new RegExp(`FAILED at: the mixture "${MIXTURES[0].name}"`));
    assert.doesNotMatch(stdout, new RegExp(MIXTURES[1].name));
    assert.doesNotMatch(readFileSync(record, 'utf8'), / down/);
  });

  it('refuses a missing or malformed version and an unknown option', () => {
    for (const args of [[], ['next'], ['0.5.0', '--yes']]) {
      const { status, stderr } = run(dir, ...args);

      assert.equal(status, 2, args.join(' '));
      assert.match(stderr, /usage:/);
    }
    assert.equal(existsSync(calls), false);
  });
});

describe('the stack client', () => {
  let server;
  let client;
  const connections = [];

  // The app answers the login and the token; the realtime service is a second server, with a voting and another person.
  before(async () => {
    const app = createServer((_request, response) => {
      response.end(JSON.stringify({ access_token: 'x', token: 'x' }));
    });
    const realtime = createServer();
    new WebSocketServer({ server: realtime }).on('connection', (socket, request) => {
      if (request.url.includes('board=refused')) {
        socket.close(4401);
        return;
      }
      connections.push(socket);
      socket.on('message', (data) => {
        const decoder = decoding.createDecoder(new Uint8Array(data));
        const type = decoding.readVarUint(decoder);
        // Presence comes back under another client id, as that of another person.
        if (type === 1) {
          const update = decoding.createDecoder(decoding.readVarUint8Array(decoder));
          decoding.readVarUint(update);
          const id = decoding.readVarUint(update);
          const clock = decoding.readVarUint(update);
          socket.send(presence(id + 1, clock, decoding.readVarString(update)));
        } else if (decoding.readVarUint(decoder) === 0) {
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, 0);
          encoding.writeVarUint(encoder, 1);
          encoding.writeVarUint8Array(encoder, Y.encodeStateAsUpdate(new Y.Doc()));
          socket.send(encoding.toUint8Array(encoder));
        }
      });
    });
    server = [app, realtime];
    for (const s of server) await new Promise((resolve) => s.listen(0, '127.0.0.1', resolve));
    const address = (s) => `http://127.0.0.1:${s.address().port}`;
    process.env.APP = process.env.KEYCLOAK = address(app);
    // An instance of its own: the one the mixtures imported has read APP before it was set.
    const stack = await import('../../scripts/stack-client.mjs?stand-in');
    await stack.login('dev1');
    client = { open: (board) => stack.openDocument(board, { realtime: address(realtime) }) };
  });

  after(() => {
    for (const s of server) s.close();
  });

  function presence(id, clock, state) {
    const update = encoding.createEncoder();
    encoding.writeVarUint(update, 1);
    encoding.writeVarUint(update, id);
    encoding.writeVarUint(update, clock);
    encoding.writeVarString(update, state);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, 1);
    encoding.writeVarUint8Array(encoder, encoding.toUint8Array(update));
    return encoding.toUint8Array(encoder);
  }

  it('connects to the given realtime service and takes its presence and voting messages', async () => {
    const open = await client.open('b1');
    const voting = encoding.createEncoder();
    encoding.writeVarUint(voting, 5);
    encoding.writeVarString(voting, JSON.stringify({ voting: { id: 'v1' } }));
    connections.at(-1).send(encoding.toUint8Array(voting));
    open.setPresence({ name: 'here' });
    await open.flush();

    assert.deepEqual(open.votings, [{ voting: { id: 'v1' } }]);
    assert.deepEqual([...open.presence.values()], [{ name: 'here' }]);

    connections.at(-1).send(presence(open.doc.clientID + 1, 2, 'null'));
    await open.flush();

    assert.equal(open.presence.size, 0);
    await open.close();
  });

  it('fails at once when the connection is refused', async () => {
    await assert.rejects(client.open('refused'), /was closed \(4401\)/);
  });
});
