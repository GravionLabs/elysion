// A client of a running Elysion stack for `fill-stack.mjs`: log in, call the API and open a board's document like the canvas.
// Options: APP (default http://localhost), KEYCLOAK (default http://localhost:8081).
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import WebSocket from 'ws';
import * as Y from 'yjs';

const APP = process.env.APP ?? 'http://localhost';
const KEYCLOAK = process.env.KEYCLOAK ?? 'http://localhost:8081';
const MESSAGE_SYNC = 0; // apps/realtime/src/yjs/protocol.ts
// The three messages of the Yjs sync protocol (y-protocols/sync), written out here: that package's peer dependency on yjs
// does not resolve from the repository root, and the protocol is only these.
const SYNC_STEP1 = 0; // "this is what I have" (a state vector); answered with step 2
const SYNC_STEP2 = 1; // "this is what you lack" (an update)
const SYNC_UPDATE = 2; // a change

let token = '';

/** Logs in as a user of the demo realm (the password is the username); the later calls are made as that user. */
export async function login(user) {
  const response = await fetch(`${KEYCLOAK}/realms/elysion/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'elysion-frontend',
      username: user,
      password: user,
    }),
  });
  const body = await response.json();
  if (!body.access_token) throw new Error(`${user} cannot log in (${response.status})`);
  token = body.access_token;
  return token;
}

/** A call of the API with a body of any type; throws on a status that is not 200, 201 or 204. */
export async function send(method, path, { body, contentType } = {}) {
  const response = await fetch(`${APP}/api${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(contentType ? { 'content-type': contentType } : {}),
    },
    body,
  });
  if (![200, 201, 204].includes(response.status)) {
    throw new Error(
      `${method} ${path}: ${response.status} ${(await response.text()).slice(0, 200)}`,
    );
  }
  return response;
}

/** A call of the API with JSON in and out; `null` for an empty answer. */
export async function api(method, path, body) {
  const response = await send(method, path, {
    body: body === undefined ? undefined : JSON.stringify(body),
    contentType: 'application/json',
  });
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

/** Opens a board's document like the canvas does: a WS token, then the sync protocol; resolves once the state arrived. */
export async function openDocument(boardId) {
  const { token: wsToken } = await api('POST', '/realtime/token', { boardId });
  const url = new URL(`${APP.replace(/^http/, 'ws')}/yjs`);
  url.searchParams.set('board', boardId);
  url.searchParams.set('token', wsToken);
  const doc = new Y.Doc();
  const socket = new WebSocket(url);
  const post = (write) => {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    write(encoder);
    if (socket.readyState === WebSocket.OPEN) socket.send(encoding.toUint8Array(encoder));
  };
  const askForState = () =>
    post((encoder) => {
      encoding.writeVarUint(encoder, SYNC_STEP1);
      encoding.writeVarUint8Array(encoder, Y.encodeStateVector(doc));
    });
  /** Those waiting for the next step 2 of the server. */
  const waiting = [];
  const nextState = () =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`the document of ${boardId} did not sync`)),
        20000,
      );
      socket.once('error', reject);
      waiting.push(() => {
        clearTimeout(timer);
        socket.off('error', reject);
        resolve();
      });
    });
  socket.on('open', askForState);
  socket.on('message', (data) => {
    const decoder = decoding.createDecoder(new Uint8Array(data));
    if (decoding.readVarUint(decoder) !== MESSAGE_SYNC) return;
    const type = decoding.readVarUint(decoder);
    if (type === SYNC_STEP1) {
      const missing = Y.encodeStateAsUpdate(doc, decoding.readVarUint8Array(decoder));
      post((encoder) => {
        encoding.writeVarUint(encoder, SYNC_STEP2);
        encoding.writeVarUint8Array(encoder, missing);
      });
    } else if (type === SYNC_STEP2 || type === SYNC_UPDATE) {
      Y.applyUpdate(doc, decoding.readVarUint8Array(decoder), 'server');
      if (type === SYNC_STEP2) waiting.shift()?.();
    }
  });
  await nextState();
  doc.on('update', (update, origin) => {
    if (origin === 'server') return;
    post((encoder) => {
      encoding.writeVarUint(encoder, SYNC_UPDATE);
      encoding.writeVarUint8Array(encoder, update);
    });
  });
  return {
    doc,
    /** Resolves once the realtime service has every change made here: it answers in the order it was sent to. */
    flush: async () => {
      const answered = nextState();
      askForState();
      await answered;
    },
    /** Waits a little so the realtime service has the changes (it saves two seconds after the last one), then closes. */
    close: async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      socket.close();
      await new Promise((resolve) => socket.once('close', resolve));
    },
  };
}
