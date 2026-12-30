// The mixtures of two releases that a rolling update goes through (ADR 0037), and the checks of `scripts/side-by-side.sh`
// that need an open client:
//
//   node scripts/side-by-side.mjs mixtures <release>            the mixtures, one line each, with the image tag of each service
//   node scripts/side-by-side.mjs ready [realtime...]           waits until the app and each realtime service serve a board
//   node scripts/side-by-side.mjs calls                         a voting and a saved version of a board that a client has open
//   node scripts/side-by-side.mjs share <state.json> <a> <b>    a client on each of two realtime services shares a board
//   node scripts/side-by-side.mjs stored <state.json> <a> <b>   that board still holds the edits of both
//
// A realtime address is `http://host:port`. Options: APP and KEYCLOAK as for `fill-stack.mjs`.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as Y from 'yjs';
import { differences } from './board-content.mjs';
import { api, login, openDocument, send } from './stack-client.mjs';

/**
 * Per mixture, who runs: `old` is the release, `new` the build of the checkout. `realtime-next` is a second realtime
 * service; a mixture with it checks a board shared by clients of both.
 */
export const MIXTURES = [
  {
    id: 'new-backend',
    name: 'new backend, old BFF and old realtime service',
    services: { bff: 'old', realtime: 'old', 'business-backend': 'new', frontend: 'old' },
  },
  {
    id: 'old-backend',
    name: 'old backend on the migrated database, new BFF and new realtime service',
    services: { bff: 'new', realtime: 'new', 'business-backend': 'old', frontend: 'new' },
  },
  {
    id: 'two-realtimes',
    name: 'one realtime service of each release, old BFF',
    services: {
      bff: 'old',
      realtime: 'old',
      'realtime-next': 'new',
      'business-backend': 'new',
      frontend: 'old',
    },
  },
];

/** The image tag of the checkout's build. */
export const CANDIDATE = 'candidate';

/** The order of the tags on a line of `mixtures`; `-` for a service the mixture does not run. */
const COLUMNS = ['bff', 'realtime', 'business-backend', 'frontend', 'realtime-next'];

const ok = (message) => console.log(`ok  ${message}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(what, done, timeout = 20000) {
  const end = Date.now() + timeout;
  while (!done()) {
    if (Date.now() > end) throw new Error(`${what}: not within ${timeout / 1000} seconds`);
    await sleep(100);
  }
}

const element = (id) => ({ id, type: 'rectangle', x: 0, y: 0, width: 10, height: 10, version: 1 });
const elementsOf = (client) => client.doc.getMap('elements').toJSON();
const draw = (client, id) => client.doc.getMap('elements').set(id, element(id));

function compare(where, expected, actual) {
  const [first] = differences(expected, actual);
  if (first) throw new Error(`${where}: ${first}`);
}

const makeBoard = (name) => api('POST', '/boards', { name: `Side by side: ${name}` });

/**
 * The two calls of the backend to the realtime service, on a board the clients have open: a voting reaches every client
 * (message type 5), and a saved version holds the elements of the open board.
 */
async function backendCalls(boardId, clients) {
  const voting = await api('POST', `/boards/${boardId}/votings`, {
    name: 'Side by side',
    votesPerPerson: 1,
  });
  await until('the voting did not reach every open client as message type 5', () =>
    clients.every((client) => client.votings.some((v) => v.voting?.id === voting.id)),
  );
  ok('the voting reached every open client');

  const { id } = await api('POST', `/boards/${boardId}/snapshots`, { name: 'Side by side' });
  const state = await send('GET', `/boards/${boardId}/snapshots/${id}/document`);
  const saved = new Y.Doc();
  Y.applyUpdate(saved, new Uint8Array(await state.arrayBuffer()));
  compare('the saved version', elementsOf(clients[0]), saved.getMap('elements').toJSON());
  ok('the saved version holds the elements of the open board');
}

async function calls() {
  const board = await makeBoard('calls');
  const client = await openDocument(board.id);
  draw(client, 'drawn');
  // Saving a version stores the open board first, so the realtime service needs the element before it is asked.
  await client.flush();
  await backendCalls(board.id, [client]);
  await client.close();
}

async function share(statePath, first, second) {
  const board = await makeBoard('shared');
  const a = await openDocument(board.id, { realtime: first });
  const b = await openDocument(board.id, { realtime: second });
  draw(a, 'from-first');
  draw(b, 'from-second');
  const both = (client) => ['from-first', 'from-second'].every((id) => id in elementsOf(client));
  await until('the clients do not see the edits of each other', () => both(a) && both(b));
  ok('each client sees the edits of the other');

  a.setPresence({ name: 'first' });
  b.setPresence({ name: 'second' });
  const sees = (client, name) => [...client.presence.values()].some((s) => s.name === name);
  await until(
    'the clients do not see the presence of each other',
    () => sees(a, 'second') && sees(b, 'first'),
  );
  ok('each client sees the presence of the other');

  await backendCalls(board.id, [a, b]);
  const elements = elementsOf(a);
  await a.close();
  await b.close();
  writeFileSync(statePath, JSON.stringify({ boardId: board.id, elements }));
}

async function stored(statePath, ...addresses) {
  const { boardId, elements } = JSON.parse(readFileSync(statePath, 'utf8'));
  for (const realtime of addresses) {
    const client = await openDocument(boardId, { realtime });
    compare(`the stored document, read through ${realtime}`, elements, elementsOf(client));
    await client.close();
  }
  ok('the stored document holds the edits of both clients');
}

/** Asks until the app serves its page, its API and a board's document, also through each of the given realtime services. */
async function ready(...addresses) {
  const end = Date.now() + 180000;
  for (;;) {
    try {
      const page = await fetch(process.env.APP ?? 'http://localhost', {
        headers: { accept: 'text/html' },
      });
      if (!page.ok) throw new Error(`the app answers ${page.status}`);
      await login('dev1');
      const board = await makeBoard('ready');
      for (const realtime of [undefined, ...addresses]) {
        const client = await openDocument(board.id, { realtime });
        await client.close();
      }
      await send('DELETE', `/boards/${board.id}`);
      ok('the stack serves');
      return;
    } catch (error) {
      if (Date.now() > end)
        throw new Error(`the stack is not ready: ${error.message}`, { cause: error });
      await sleep(2000);
    }
  }
}

function mixtures(release) {
  if (!release) throw new Error('mixtures needs the release');
  const tags = { old: release, new: CANDIDATE };
  for (const { id, name, services } of MIXTURES) {
    const columns = COLUMNS.map((service) => tags[services[service]] ?? '-');
    console.log([id, ...columns, name].join('\t'));
  }
}

const commands = { mixtures, ready, calls, share, stored };

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, ...args] = process.argv.slice(2);
  if (!Object.hasOwn(commands, command ?? '')) {
    console.error(`usage: node scripts/side-by-side.mjs <${Object.keys(commands).join('|')}> ...`);
    process.exit(2);
  }
  try {
    // `ready` logs in itself, again and again until that works.
    if (!['mixtures', 'ready'].includes(command)) await login('dev1');
    await commands[command](...args);
  } catch (error) {
    console.error(`FAILED: ${error.message}`);
    // An open socket would keep the process alive.
    process.exit(1);
  }
}
