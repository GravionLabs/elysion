import 'fake-indexeddb/auto';
import { waitFor } from '@testing-library/dom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ELEMENT_TAG_NAME } from './element';
import type { OfflineState } from './yjs/offline-work';
import { startTestYjsServer, type TestYjsServer } from './yjs/test-yjs-server';

type CanvasElement = HTMLElement & { insertFile(file: Blob): Promise<number> };

const RECTANGLE = {
  type: 'excalidraw',
  version: 2,
  elements: [{ id: 'r1', type: 'rectangle', x: 0, y: 0, width: 80, height: 40 }],
};

describe('a canvas that is too old for the service, through the element (ADR 0037)', () => {
  let server: TestYjsServer;
  beforeAll(async () => {
    server = await startTestYjsServer();
  });
  afterAll(async () => {
    await server.close();
  });

  /** Mounts the element on the board and waits until it has the board. */
  async function open(board: string) {
    const el = document.createElement(ELEMENT_TAG_NAME) as CanvasElement;
    el.setAttribute('yjs-server-url', server.url);
    el.setAttribute('board-id', board);
    const events: string[] = [];
    let offline: OfflineState | undefined;
    for (const name of ['synced', 'outdated']) el.addEventListener(name, () => events.push(name));
    el.addEventListener('status', (event) =>
      events.push((event as CustomEvent<{ status: string }>).detail.status),
    );
    el.addEventListener('offline', (event) => {
      offline = (event as CustomEvent<OfflineState>).detail;
    });
    document.body.appendChild(el);
    await waitFor(() => expect(events).toContain('synced'));
    return { el, events, offline: () => offline };
  }

  it('says so once, keeps what is drawn on the device and sends it after the reload', async () => {
    const board = `outdated-${crypto.randomUUID()}`;
    const elements = server.docOf(board).getMap('elements');
    const tab = await open(board);

    server.closeConnections(4410);
    await waitFor(() => expect(tab.events).toContain('outdated'));
    await waitFor(() => expect(tab.offline()).toMatchObject({ offline: true, stored: true }));
    await waitFor(async () => expect(await tab.el.insertFile(file())).toBe(1));
    await waitFor(() => expect(tab.offline()?.pending).toBeGreaterThan(0));

    expect(tab.events).toEqual(['connecting', 'connected', 'synced', 'disconnected', 'outdated']);
    expect(server.connectionUrls()).toHaveLength(1);
    expect(elements.size).toBe(0);
    tab.el.remove();

    const reloaded = await open(board);
    await waitFor(() => expect(elements.size).toBe(1));
    reloaded.el.remove();
  });
});

const file = () => new Blob([JSON.stringify(RECTANGLE)]);
