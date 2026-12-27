import { waitFor } from '@testing-library/dom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ELEMENT_TAG_NAME } from './element';
import { startTestYjsServer, type TestYjsServer } from './yjs/test-yjs-server';

describe('the role of the person through the element (#1076)', () => {
  let server: TestYjsServer;
  beforeAll(async () => {
    server = await startTestYjsServer();
  });
  afterAll(async () => {
    await server.close();
  });

  it('announces the role the server sends as the role event, and no notice of its own', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME);
    el.setAttribute('yjs-server-url', server.url);
    el.setAttribute('board-id', `role-${crypto.randomUUID()}`);
    const roles: unknown[] = [];
    const notices: unknown[] = [];
    el.addEventListener('role', (event) => roles.push((event as CustomEvent).detail));
    el.addEventListener('notice', (event) => notices.push(event));
    document.body.appendChild(el);
    await waitFor(() => expect(server.connectionUrls().length).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 100));

    server.sendRole({ role: 'viewer' });

    await waitFor(() => expect(roles).toEqual([{ role: 'viewer' }]));
    expect(notices).toEqual([]);
    el.remove();
  });
});
