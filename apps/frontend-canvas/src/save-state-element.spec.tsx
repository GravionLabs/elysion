import { waitFor } from '@testing-library/dom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ELEMENT_TAG_NAME } from './element';
import { startTestYjsServer, type TestYjsServer } from './yjs/test-yjs-server';

describe('a save that keeps failing, through the element (#1091)', () => {
  let server: TestYjsServer;
  beforeAll(async () => {
    server = await startTestYjsServer();
  });
  afterAll(async () => {
    await server.close();
  });

  it('raises savestate only on a change, and takes it back when the connection drops', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME);
    el.setAttribute('yjs-server-url', server.url);
    el.setAttribute('board-id', `save-${crypto.randomUUID()}`);
    const states: unknown[] = [];
    el.addEventListener('savestate', (event) => states.push((event as CustomEvent).detail));
    document.body.appendChild(el);
    await waitFor(() => expect(server.connectionUrls().length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 100));

    server.sendSaveState('{"failing":false}');
    server.sendSaveState('{"failing":true}');
    server.sendSaveState('{"failing":true}');
    await waitFor(() => expect(states).toEqual([{ failing: true }]));
    server.dropConnections();

    await waitFor(() => expect(states).toEqual([{ failing: true }, { failing: false }]));
    el.remove();
  });
});
