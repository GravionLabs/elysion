// Fills a running Elysion stack with data that an upgrade has to carry along, and checks that it is still the same afterwards
// (the upgrade job of the container workflow, #694; also for a load test and for trying an upgrade by hand):
//
//   node scripts/fill-stack.mjs fill   [manifest.json]   makes rooms, boards with content, a file, a version, a vote and a
//                                                        template
//   node scripts/fill-stack.mjs verify [manifest.json]   reads it all back and fails at the first difference
//                                                        (the image comes last)
//
// `verify --allow-lost-content-type` prints a note instead of failing when the image is served as application/octet-stream
// instead of image/png: the restore of a backup made with 0.5.0 loses the content type (#1254).
//
// What it makes (as the demo user dev1, over the same API and WebSocket the app uses): two rooms, six boards (the first
// five in a room, the last in none) with 10, 20, ... 60 elements each pushed through a Yjs client, and a template. The
// first board also has an image and a dot voting with two votes; the second has a saved version and is changed after it.
// The manifest records what was written, element by element; `verify` opens each board's document through the WebSocket
// like a browser does and compares it (ADR 0037).
//
// Options: APP (default http://localhost), KEYCLOAK (default http://localhost:8081), FILL_USER (default dev1; the password is
// the username, as in the demo realm).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import * as Y from 'yjs';
import { differences } from './board-content.mjs';
import { api, login, openDocument, send } from './stack-client.mjs';

const USER = process.env.FILL_USER ?? 'dev1';
// A 1x1 PNG, the same as in backup-rehearsal.sh.
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const LOST_TYPE_FLAG = '--allow-lost-content-type';
const args = process.argv.slice(2);
const allowLostContentType = args.includes(LOST_TYPE_FLAG);
const [mode, manifestPath = 'fill-manifest.json'] = args.filter((arg) => arg !== LOST_TYPE_FLAG);
if (mode !== 'fill' && mode !== 'verify') {
  console.error(
    `usage: node scripts/fill-stack.mjs <fill|verify> [manifest.json] [${LOST_TYPE_FLAG}]`,
  );
  process.exit(2);
}

function fail(message) {
  console.error(`FAILED: ${message}`);
  process.exit(1);
}
const ok = (message) => console.log(`ok  ${message}`);

/** Fails with the first difference between the elements `fill` wrote and those the stack gave back. */
function compareElements(where, expected, actual) {
  const [first, ...more] = differences(expected, actual);
  if (first) fail(`${where}: ${first}${more.length ? ` (and ${more.length} more)` : ''}`);
}

/** An Excalidraw rectangle with every field the canvas expects, so that the board also opens in a browser. */
function rectangle(index) {
  const id = `fill-${index}-${crypto.randomUUID().slice(0, 8)}`;
  return {
    id,
    type: 'rectangle',
    x: (index % 10) * 120,
    y: Math.floor(index / 10) * 90,
    width: 100,
    height: 70,
    angle: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: '#ffec99',
    fillStyle: 'solid',
    strokeWidth: 1,
    strokeStyle: 'solid',
    roughness: 1,
    opacity: 100,
    groupIds: [],
    frameId: null,
    index: `a${String(index).padStart(4, '0')}`,
    roundness: { type: 3 },
    seed: 1000 + index,
    version: 1,
    versionNonce: 2000 + index,
    isDeleted: false,
    boundElements: null,
    updated: 1,
    link: null,
    locked: false,
  };
}

/** Saves a version of the open board and then changes, removes and adds an element; gives back the version's elements. */
async function versionAndChange(board, { doc, flush }) {
  const elements = doc.getMap('elements');
  const before = elements.toJSON();
  // Saving a version stores the open board first, so the realtime service needs the elements before it is asked.
  await flush();
  const { id } = await api('POST', `/boards/${board.id}/snapshots`, { name: 'Fill version' });
  const [changed, removed] = Object.keys(before);
  const added = rectangle(Object.keys(before).length);
  doc.transact(() => {
    const element = before[changed];
    elements.set(changed, { ...element, x: element.x + 7, version: element.version + 1 });
    elements.delete(removed);
    elements.set(added.id, added);
  });
  return { boardId: board.id, id, elements: before };
}

/** Starts a voting on the board and places a vote on each of the two elements. */
async function vote(boardId, elementIds) {
  const name = 'Fill voting';
  const voting = await api('POST', `/boards/${boardId}/votings`, { name, votesPerPerson: 3 });
  for (const elementId of elementIds) {
    await api('POST', `/boards/${boardId}/votings/${voting.id}/votes`, { elementId });
  }
  return {
    boardId,
    name,
    status: 'open',
    myVotes: elementIds.length,
    myElementVotes: Object.fromEntries(elementIds.map((id) => [id, 1])),
  };
}

/** Stores an image on the board. Its id is a hash of the content, as the canvas makes it. */
async function storeFile(boardId) {
  const bytes = Buffer.from(PNG, 'base64');
  const id = createHash('sha1').update(bytes).digest('hex');
  const contentType = 'image/png';
  await send('PUT', `/boards/${boardId}/files/${id}`, { body: bytes, contentType });
  return { boardId, id, contentType, base64: PNG };
}

async function fill() {
  await login(USER);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '');
  const rooms = [];
  for (const name of ['Fill room A', 'Fill room B']) {
    rooms.push(await api('POST', '/rooms', { name: `${name} ${stamp}` }));
  }
  ok(`made ${rooms.length} rooms`);

  const boards = [];
  let version;
  for (let n = 1; n <= 6; n++) {
    const board = await api('POST', '/boards', { name: `Fill board ${n} ${stamp}` });
    const room = n <= 3 ? rooms[0] : n <= 5 ? rooms[1] : null;
    if (room) await api('PUT', `/boards/${board.id}/room`, { roomId: room.id });
    const open = await openDocument(board.id);
    const elements = open.doc.getMap('elements');
    open.doc.transact(() => {
      for (let i = 0; i < n * 10; i++) {
        const element = rectangle(i);
        elements.set(element.id, element);
      }
    });
    if (n === 2) version = await versionAndChange(board, open);
    const written = elements.toJSON();
    await open.close();
    boards.push({ id: board.id, name: board.name, roomId: room?.id ?? null, elements: written });
  }
  const count = boards.reduce((sum, b) => sum + Object.keys(b.elements).length, 0);
  ok(`made ${boards.length} boards with content (${count} elements)`);
  ok(`saved a version of "${boards[1].name}" and changed the board afterwards`);

  const file = await storeFile(boards[0].id);
  ok(`stored an image on "${boards[0].name}"`);
  const voting = await vote(boards[0].id, Object.keys(boards[0].elements).slice(0, 2));
  ok(`started a voting on "${boards[0].name}" and placed ${voting.myVotes} votes`);

  const scene = JSON.stringify({
    type: 'excalidraw',
    version: 2,
    source: 'fill-stack',
    elements: Array.from({ length: 5 }, (_, i) => rectangle(i)),
    appState: {},
    files: {},
  });
  const template = await api('POST', '/templates', {
    name: `Fill template ${stamp}`,
    description: 'made by fill-stack',
    scene,
  });
  ok(`made the template "${template.name}"`);

  writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        user: USER,
        rooms,
        boards,
        file,
        version,
        voting,
        template: { id: template.id, name: template.name, scene },
      },
      null,
      2,
    ),
  );
  ok(`wrote ${manifestPath}`);
}

async function verify() {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  await login(manifest.user);
  const nameOf = (boardId) => manifest.boards.find((b) => b.id === boardId).name;

  const rooms = await api('GET', '/rooms');
  for (const room of manifest.rooms) {
    if (!rooms.some((r) => r.id === room.id && r.name === room.name))
      fail(`the room "${room.name}" is gone`);
  }
  ok(`the ${manifest.rooms.length} rooms are there`);

  const listed = await api('GET', '/boards');
  for (const board of manifest.boards) {
    const found = listed.find((b) => b.id === board.id);
    if (!found) fail(`the board "${board.name}" is gone`);
    if (found.name !== board.name)
      fail(`the board ${board.id} is called "${found.name}", not "${board.name}"`);
    if ((found.roomId ?? null) !== board.roomId)
      fail(`the board "${board.name}" is in another room`);
  }
  ok(`the ${manifest.boards.length} boards are listed, each in its room`);

  for (const board of manifest.boards) {
    const { doc, close } = await openDocument(board.id);
    compareElements(`"${board.name}"`, board.elements, doc.getMap('elements').toJSON());
    await close();
  }
  ok('every document opens with its elements as they were written');

  const { file, version, voting } = manifest;
  const state = await send('GET', `/boards/${version.boardId}/snapshots/${version.id}/document`);
  const saved = new Y.Doc();
  Y.applyUpdate(saved, new Uint8Array(await state.arrayBuffer()));
  compareElements(
    `the version of "${nameOf(version.boardId)}"`,
    version.elements,
    saved.getMap('elements').toJSON(),
  );
  ok('the version has the elements from before the change');

  const current = await api('GET', `/boards/${voting.boardId}/voting`);
  if (!current) fail(`the voting of "${nameOf(voting.boardId)}" is gone`);
  for (const field of ['name', 'status', 'myVotes', 'myElementVotes']) {
    if (!isDeepStrictEqual(current[field], voting[field])) {
      fail(
        `the voting of "${nameOf(voting.boardId)}": ${field} is ${JSON.stringify(current[field])}, not ${JSON.stringify(voting[field])}`,
      );
    }
  }
  ok('the voting has its name, its status and its votes');

  const templates = await api('GET', '/templates');
  if (!templates.some((t) => t.id === manifest.template.id && t.name === manifest.template.name)) {
    fail(`the template "${manifest.template.name}" is gone`);
  }
  if (!templates.some((t) => t.name === 'Welcome to Elysion'))
    fail('the built-in templates are missing');
  const template = await api('GET', `/templates/${manifest.template.id}`);
  const expected = JSON.parse(manifest.template.scene);
  const actual = JSON.parse(template.scene);
  if (!isDeepStrictEqual(actual, expected)) {
    const where = `the scene of the template "${manifest.template.name}"`;
    const byId = (scene) => Object.fromEntries((scene.elements ?? []).map((e) => [e.id, e]));
    compareElements(where, byId(expected), byId(actual));
    fail(`${where} differs outside its elements' fields`);
  }
  ok('the template has its scene, and the built-in ones are there');
  // Last, so that it hides nothing: a restore of a backup made up to 0.5.0 loses the content type (#1254).
  const stored = await send('GET', `/boards/${file.boardId}/files/${file.id}`);
  if (!Buffer.from(await stored.arrayBuffer()).equals(Buffer.from(file.base64, 'base64')))
    fail(`the image of "${nameOf(file.boardId)}" has other bytes`);
  const type = stored.headers.get('content-type');
  const wrongType = `the image of "${nameOf(file.boardId)}" is ${type}, not ${file.contentType}`;
  if (type === file.contentType) {
    ok('the image has its bytes and its content type');
  } else if (
    allowLostContentType &&
    type === 'application/octet-stream' &&
    file.contentType === 'image/png'
  ) {
    console.log(`note  ${wrongType}: the backup of 0.5.0 loses the content type (#1254)`);
    ok('the image has its bytes');
  } else {
    fail(wrongType);
  }
  console.log('Everything the stack was filled with is still the same.');
}

try {
  await (mode === 'fill' ? fill() : verify());
} catch (error) {
  // An open socket would keep the process alive.
  fail(error.message);
}
