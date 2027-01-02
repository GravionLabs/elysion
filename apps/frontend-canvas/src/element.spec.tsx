import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { ELEMENT_TAG_NAME } from './element';
import { fakeVotingApi } from './facilitation/fake-voting-api';
import type { VotingApi } from './facilitation/voting';
import { LocalBoardSocket } from './local/local-board-socket';

const ELEMENT_OBSERVES = (
  customElements.get(ELEMENT_TAG_NAME) as unknown as { observedAttributes: string[] }
).observedAttributes;

describe('elysion-canvas custom element', () => {
  it('previews a scene without a board and gives nothing for an empty or unreadable one (#953)', async () => {
    const element = customElements.get(ELEMENT_TAG_NAME) as unknown as {
      previewScene(scene: string): Promise<Blob | null>;
    };

    expect(await element.previewScene('not json')).toBeNull();
    expect(await element.previewScene('{}')).toBeNull();
    expect(
      await element.previewScene(JSON.stringify({ elements: [{ isDeleted: true }] })),
    ).toBeNull();
  });

  it('makes no PDF of an empty or unreadable scene', async () => {
    const element = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
      exportScenePdf(scene: string): Promise<Blob | null>;
    };

    expect(await element.exportScenePdf('not json')).toBeNull();
    expect(await element.exportScenePdf(JSON.stringify({ elements: [] }))).toBeNull();
  });

  it('registers itself and renders when attached to the DOM', async () => {
    expect(customElements.get(ELEMENT_TAG_NAME)).toBeDefined();

    const el = document.createElement(ELEMENT_TAG_NAME);
    el.setAttribute('board-id', 'test-board');
    el.setAttribute('yjs-server-url', 'ws://localhost:9999/yjs');

    const readyHandler = vi.fn();
    el.addEventListener('ready', readyHandler);

    document.body.appendChild(el);

    expect(readyHandler).toHaveBeenCalledOnce();
    await waitFor(() => expect(el.querySelector('[data-testid="toolbar-rectangle"]')).toBeTruthy());

    document.body.removeChild(el);
  });

  it('announces the connection status as a status event', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME);
    const statuses: string[] = [];
    el.addEventListener('status', (event) => statuses.push((event as CustomEvent).detail.status));

    document.body.appendChild(el);
    await waitFor(() => expect(statuses).toContain('connecting'));

    document.body.removeChild(el);
  });

  it('announces a failed connection as an error event with a message', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME);
    el.setAttribute('yjs-server-url', 'ws://127.0.0.1:1/yjs'); // nothing listens on port 1
    const messages: string[] = [];
    el.addEventListener('error', (event) =>
      messages.push((event as unknown as CustomEvent).detail?.message),
    );

    document.body.appendChild(el);
    await waitFor(() => expect(messages.length).toBeGreaterThan(0), { timeout: 3000 });

    expect(messages[0]).toMatch(/connection/i);
    document.body.removeChild(el);
  });

  it('takes the user name and color as attributes without restarting the canvas', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME);
    const statuses: string[] = [];
    el.addEventListener('status', (event) => statuses.push((event as CustomEvent).detail.status));
    document.body.appendChild(el);
    await waitFor(() => expect(statuses).toContain('connecting'));
    const connectsBefore = statuses.filter((status) => status === 'connecting').length;

    el.setAttribute('user-name', 'Ada');
    el.setAttribute('user-color', '#14b8a6');
    await waitFor(() => expect(el.querySelector('[data-testid="toolbar-rectangle"]')).toBeTruthy());

    expect(ELEMENT_OBSERVES).toEqual(expect.arrayContaining(['user-name', 'user-color']));
    expect(statuses.filter((status) => status === 'connecting')).toHaveLength(connectsBefore);
    document.body.removeChild(el);
  });

  it('has a tokenProvider property that is used for the connection and can be set later', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
      tokenProvider?: () => Promise<string | null>;
    };
    el.setAttribute('yjs-server-url', 'ws://127.0.0.1:1/yjs'); // nothing listens: the point is that the provider is asked
    const asked = vi.fn(async () => null); // null: the host does not want a connection
    expect(el.tokenProvider).toBeUndefined();

    el.tokenProvider = asked;
    document.body.appendChild(el);

    await waitFor(() => expect(asked).toHaveBeenCalled());
    expect(el.tokenProvider).toBe(asked);
    document.body.removeChild(el);
  });

  it('takes a tokenProvider that was set before the element was upgraded (the script loads lazily)', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
      tokenProvider?: () => Promise<string | null>;
    };
    el.setAttribute('yjs-server-url', 'ws://127.0.0.1:1/yjs');
    const asked = vi.fn(async () => null);
    // What a host's property binding leaves on an element that is not upgraded yet: an own data property.
    Object.defineProperty(el, 'tokenProvider', {
      value: asked,
      writable: true,
      configurable: true,
      enumerable: true,
    });
    expect(Object.getOwnPropertyDescriptor(el, 'tokenProvider')?.value).toBe(asked);

    document.body.appendChild(el);

    await waitFor(() => expect(asked).toHaveBeenCalled());
    expect(Object.getOwnPropertyDescriptor(el, 'tokenProvider')).toBeUndefined(); // the accessor is in charge again
    expect(el.tokenProvider).toBe(asked);
    document.body.removeChild(el);
  });

  it('connects with the webSocketImpl property, also when it was set before the element was upgraded', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
      webSocketImpl?: typeof WebSocket;
    };
    expect(el.webSocketImpl).toBeUndefined();
    Object.defineProperty(el, 'webSocketImpl', {
      value: LocalBoardSocket,
      writable: true,
      configurable: true,
      enumerable: true,
    });
    const statuses: string[] = [];
    el.addEventListener('status', (event) => statuses.push((event as CustomEvent).detail.status));

    document.body.appendChild(el);

    expect(Object.getOwnPropertyDescriptor(el, 'webSocketImpl')).toBeUndefined(); // the accessor is in charge again
    expect(el.webSocketImpl).toBe(LocalBoardSocket);
    await waitFor(() => expect(statuses).toContain('connected'));
    document.body.removeChild(el);
  });

  it('has a clockOffsetMs property, 0 by default, also when it was set before the element was upgraded', () => {
    const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
      clockOffsetMs?: number;
    };
    expect(el.clockOffsetMs).toBe(0);
    Object.defineProperty(el, 'clockOffsetMs', {
      value: 1500,
      writable: true,
      configurable: true,
      enumerable: true,
    });

    document.body.appendChild(el);

    expect(Object.getOwnPropertyDescriptor(el, 'clockOffsetMs')).toBeUndefined();
    expect(el.clockOffsetMs).toBe(1500);
    el.clockOffsetMs = Number.NaN;
    expect(el.clockOffsetMs).toBe(0);
    document.body.removeChild(el);
  });

  it('has a fileStore property, also when it was set before the element was upgraded', () => {
    const store = { put: vi.fn(async () => undefined), get: vi.fn(async () => new Blob()) };
    const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
      fileStore?: typeof store;
    };
    expect(el.fileStore).toBeUndefined();
    Object.defineProperty(el, 'fileStore', {
      value: store,
      writable: true,
      configurable: true,
      enumerable: true,
    });

    document.body.appendChild(el);

    expect(Object.getOwnPropertyDescriptor(el, 'fileStore')).toBeUndefined(); // the accessor is in charge again
    expect(el.fileStore).toBe(store);
    document.body.removeChild(el);
  });

  it('has a mentionDirectory property, also when it was set early, and observes can-moderate (#733)', () => {
    const directory = vi.fn(async () => [{ id: 'u1', name: 'Ann' }]);
    const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
      mentionDirectory?: typeof directory;
    };
    Object.defineProperty(el, 'mentionDirectory', {
      value: directory,
      writable: true,
      configurable: true,
      enumerable: true,
    });

    document.body.appendChild(el);

    expect(Object.getOwnPropertyDescriptor(el, 'mentionDirectory')).toBeUndefined();
    expect(el.mentionDirectory).toBe(directory);
    expect(ELEMENT_OBSERVES).toContain('can-moderate');
    document.body.removeChild(el);
  });

  it('has a mentionSearch property, also when it was set early (#733)', () => {
    const search = vi.fn(async () => [{ id: 'u1', name: 'Ann' }]);
    const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
      mentionSearch?: typeof search;
    };
    Object.defineProperty(el, 'mentionSearch', {
      value: search,
      writable: true,
      configurable: true,
      enumerable: true,
    });

    document.body.appendChild(el);

    expect(Object.getOwnPropertyDescriptor(el, 'mentionSearch')).toBeUndefined();
    expect(el.mentionSearch).toBe(search);
    document.body.removeChild(el);
  });

  it('has a snapshotApi property, also when it was set early, that makes the History panel available (#846)', async () => {
    const api = {
      list: vi.fn(async () => []),
      create: vi.fn(),
      rename: vi.fn(),
      remove: vi.fn(),
      document: vi.fn(),
    };
    const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
      snapshotApi?: typeof api;
    };
    Object.defineProperty(el, 'snapshotApi', {
      value: api,
      writable: true,
      configurable: true,
      enumerable: true,
    });

    document.body.appendChild(el);

    expect(Object.getOwnPropertyDescriptor(el, 'snapshotApi')).toBeUndefined();
    expect(el.snapshotApi).toBe(api);
    await waitFor(() =>
      expect(el.querySelector('[data-testid="elysion-tool-comments"]')).toBeTruthy(),
    );
    // The canvas registers its Alt+H handler in an effect that can run after the comments button is in the DOM, so a key
    // sent too early is lost. The handler calls preventDefault() when it takes the key: fireEvent returns false then.
    // Send again until it is taken; a second take would close the panel, so stop at the first one.
    await waitFor(() => {
      const notTaken = fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH', altKey: true });
      expect(notTaken).toBe(false);
    });
    await waitFor(() => expect(el.querySelector('aside.elysion-history')).toBeTruthy());
    expect(within(el).getByRole('heading', { name: 'History' })).toBeTruthy();
    document.body.removeChild(el);
  });

  it('has a comments button that opens the panel inside the element (#733)', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME);
    el.setAttribute('board-id', `comments-${crypto.randomUUID()}`);
    document.body.appendChild(el);
    await waitFor(() =>
      expect(el.querySelector('[data-testid="elysion-tool-comments"]')).toBeTruthy(),
    );

    (el.querySelector('[data-testid="elysion-tool-comments"]') as HTMLElement).click();

    await waitFor(() => expect(el.querySelector('aside.elysion-comments')).toBeTruthy());
    document.body.removeChild(el);
  });

  it('offers no image tool until the images-enabled attribute is set', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME);
    document.body.appendChild(el);

    await waitFor(() => expect(el.querySelector('[data-testid="elysion-tool-text"]')).toBeTruthy());
    expect(el.querySelector('[data-testid="elysion-tool-image"]')).toBeNull();

    el.setAttribute('images-enabled', '');
    await waitFor(() =>
      expect(el.querySelector('[data-testid="elysion-tool-image"]')).toBeTruthy(),
    );

    el.removeAttribute('images-enabled');
    await waitFor(() => expect(el.querySelector('[data-testid="elysion-tool-image"]')).toBeNull());
    document.body.removeChild(el);
  });

  it('shows a viewer the board in view mode: no drawing tools, no import, only the zoom', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
      importFile(file: Blob): Promise<number>;
      insertFile(file: Blob): Promise<number>;
    };
    el.setAttribute('readonly', '');
    document.body.appendChild(el);

    await waitFor(() => expect(el.querySelector('.excalidraw--view-mode')).toBeTruthy());
    expect(el.querySelector('[data-testid="elysion-tool-rectangle"]')).toBeNull();
    expect(el.querySelector('[data-testid="elysion-tool-sticky"]')).toBeNull();
    expect(el.querySelector('[data-testid="elysion-undo"]')).toBeNull();
    expect(el.querySelector('[data-testid="elysion-zoom-in"]')).toBeTruthy();
    await expect(el.importFile(new Blob(['{}']))).rejects.toThrow('read-only');
    await expect(el.insertFile(new Blob(['{}']))).rejects.toThrow('read-only');
    document.body.removeChild(el);
  });

  it('gives an editor the tools, and follows the readonly attribute when it changes', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME);
    document.body.appendChild(el);
    await waitFor(() =>
      expect(el.querySelector('[data-testid="elysion-tool-rectangle"]')).toBeTruthy(),
    );
    expect(el.querySelector('.excalidraw--view-mode')).toBeNull();

    el.setAttribute('readonly', '');
    await waitFor(() => expect(el.querySelector('.excalidraw--view-mode')).toBeTruthy());
    expect(el.querySelector('[data-testid="elysion-tool-rectangle"]')).toBeNull();

    el.removeAttribute('readonly');
    await waitFor(() =>
      expect(el.querySelector('[data-testid="elysion-tool-rectangle"]')).toBeTruthy(),
    );
    expect(el.querySelector('.excalidraw--view-mode')).toBeNull();
    document.body.removeChild(el);
  });

  it('exposes toggleLibrary() and announces the sidebar as a librarychange event', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & { toggleLibrary(): void };
    const changes: boolean[] = [];
    el.addEventListener('librarychange', (event) =>
      changes.push((event as CustomEvent).detail.open),
    );

    // Before the canvas is up, the method is there and harmless.
    expect(() => el.toggleLibrary()).not.toThrow();

    document.body.appendChild(el);
    await waitFor(() => expect(el.querySelector('[data-testid="toolbar-rectangle"]')).toBeTruthy());

    el.toggleLibrary();
    await waitFor(() => expect(changes).toEqual([true]));
    el.toggleLibrary();
    await waitFor(() => expect(changes).toEqual([true, false]));

    document.body.removeChild(el);
  });

  it('imports a file it was given before the canvas was up, unless it is taken away first (#1350)', async () => {
    const mount = () => {
      const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
        importFile(file: Blob): Promise<number>;
      };
      el.setAttribute('board-id', `early-${crypto.randomUUID()}`);
      document.body.appendChild(el);
      return el;
    };
    const elements = convertToExcalidrawElements([{ type: 'rectangle', x: 0, y: 0 }]);
    const file = new Blob([JSON.stringify({ type: 'excalidraw', elements })]);
    const stays = mount();
    const goes = mount();

    const imported = stays.importFile(file);
    const abandoned = goes.importFile(file);
    goes.remove();

    await expect(abandoned).rejects.toThrow('not ready');
    await expect(imported).resolves.toBe(1);
    stays.remove();
  });

  it('has export and import methods that are safe before the canvas is up', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
      exportBoard(format: string): Promise<Blob | null>;
      importFile(file: Blob): Promise<number>;
      insertFile(file: Blob): Promise<number>;
    };

    await expect(el.exportBoard('svg')).resolves.toBeNull();
    await expect(el.importFile(new Blob(['{}']))).rejects.toThrow('not ready');
    await expect(el.insertFile(new Blob(['{}']))).rejects.toThrow('not ready');
  });

  it('exports through the element once the canvas is up', async () => {
    const el = document.createElement(ELEMENT_TAG_NAME) as HTMLElement & {
      exportBoard(format: string): Promise<Blob | null>;
    };
    document.body.appendChild(el);
    await waitFor(() => expect(el.querySelector('[data-testid="toolbar-rectangle"]')).toBeTruthy());

    await expect(el.exportBoard('excalidraw')).resolves.toBeNull(); // empty board, but it is answered

    document.body.removeChild(el);
  });

  describe('the shared timer', () => {
    type TimerElement = HTMLElement & {
      clockOffsetMs?: number;
      startTimer(durationMs: number): Promise<void>;
      pauseTimer(): Promise<void>;
      resumeTimer(): Promise<void>;
      extendTimer(ms: number): Promise<void>;
      stopTimer(): Promise<void>;
    };
    const mount = async (attributes: Record<string, string> = {}, clockOffsetMs?: number) => {
      const el = document.createElement(ELEMENT_TAG_NAME) as TimerElement;
      if (clockOffsetMs !== undefined) el.clockOffsetMs = clockOffsetMs;
      el.setAttribute('yjs-server-url', 'ws://localhost:9999/yjs');
      el.setAttribute('board-id', `timer-${crypto.randomUUID()}`);
      for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
      const states: Array<{ state: unknown }> = [];
      el.addEventListener('timer', (event) => states.push((event as CustomEvent).detail));
      document.body.appendChild(el);
      await waitFor(() => expect(el.querySelector('.excalidraw')).toBeTruthy());
      return { el, states };
    };

    it('has methods that reject before the canvas is up', async () => {
      const el = document.createElement(ELEMENT_TAG_NAME) as TimerElement;

      await expect(el.startTimer(60_000)).rejects.toThrow('not ready');
      await expect(el.pauseTimer()).rejects.toThrow('not ready');
      await expect(el.resumeTimer()).rejects.toThrow('not ready');
      await expect(el.extendTimer(60_000)).rejects.toThrow('not ready');
      await expect(el.stopTimer()).rejects.toThrow('not ready');
    });

    it('starts a timer and announces the state as a timer event, then every change after it', async () => {
      const { el, states } = await mount({ 'user-id': 'kc-1', 'user-name': 'Ada' });

      // The controls arrive when Excalidraw is up: ask until the element answers.
      await waitFor(async () => {
        await el.startTimer(5 * 60_000);
        expect(states.length).toBeGreaterThan(0);
      });
      expect(states.at(-1)?.state).toMatchObject({
        durationMs: 5 * 60_000,
        pausedAt: null,
        startedBy: { id: 'kc-1', name: 'Ada' },
      });

      await el.pauseTimer();
      expect(states.at(-1)?.state).toMatchObject({ pausedAt: expect.any(Number) });
      await el.resumeTimer();
      expect(states.at(-1)?.state).toMatchObject({ pausedAt: null });
      await el.extendTimer(60_000);
      expect((states.at(-1)!.state as { durationMs: number }).durationMs).toBeGreaterThan(
        5 * 60_000,
      );
      await el.stopTimer();
      expect(states.at(-1)).toEqual({ state: null });

      document.body.removeChild(el);
    });

    it('counts on the clock the host corrects with clockOffsetMs, also when that changes later', async () => {
      const { el, states } = await mount({}, 60 * 60_000);
      const startedAt = () => (states.at(-1)!.state as { startedAt: number }).startedAt;
      const expectNow = (value: number, offset: number) =>
        expect(Math.abs(value - (Date.now() + offset))).toBeLessThan(5000);
      await waitFor(async () => {
        await el.startTimer(60_000);
        expect(states.length).toBeGreaterThan(0);
      });
      expectNow(startedAt(), 60 * 60_000);

      el.clockOffsetMs = -30 * 60_000;
      // The canvas is drawn again with the new difference shortly after.
      await waitFor(async () => {
        await el.startTimer(60_000);
        expectNow(startedAt(), -30 * 60_000);
      });

      document.body.removeChild(el);
    });

    it('uses a per-tab id when the host gives none', async () => {
      const { el, states } = await mount();
      await waitFor(async () => {
        await el.startTimer(60_000);
        expect(states.length).toBeGreaterThan(0);
      });

      expect((states.at(-1)!.state as { startedBy: { id: string } }).startedBy.id).toMatch(/\S+/);
      document.body.removeChild(el);
    });

    it('rejects every method on a read-only canvas and announces nothing', async () => {
      const { el, states } = await mount({ readonly: '' });
      await waitFor(async () => {
        await expect(el.startTimer(60_000)).rejects.toThrow('read-only');
      });
      await expect(el.pauseTimer()).rejects.toThrow('read-only');
      await expect(el.resumeTimer()).rejects.toThrow('read-only');
      await expect(el.extendTimer(60_000)).rejects.toThrow('read-only');
      await expect(el.stopTimer()).rejects.toThrow('read-only');

      expect(states).toEqual([]);
      document.body.removeChild(el);
    });

    it('rejects a duration that makes no sense', async () => {
      const { el } = await mount();
      await waitFor(async () => {
        await expect(el.startTimer(-1)).rejects.toThrow('milliseconds');
      });
      document.body.removeChild(el);
    });

    it('observes user-id', () => {
      expect(ELEMENT_OBSERVES).toContain('user-id');
    });
  });

  describe('dot voting', () => {
    type VotingElement = HTMLElement & {
      votingApi: VotingApi | undefined;
      startVoting(options: {
        name?: string;
        votesPerPerson: number;
        named?: boolean;
      }): Promise<void>;
      endVoting(): Promise<void>;
      clearVotingResults(): Promise<void>;
      refreshVoting(): Promise<void>;
      scrollToElement(id: string): Promise<void>;
    };
    const mount = async (attributes: Record<string, string> = {}, withApi = true) => {
      const el = document.createElement(ELEMENT_TAG_NAME) as VotingElement;
      el.setAttribute('yjs-server-url', 'ws://localhost:9999/yjs');
      el.setAttribute('board-id', `voting-${crypto.randomUUID()}`);
      for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
      if (withApi) el.votingApi = fakeVotingApi().api;
      const sessions: Array<{ session: Record<string, unknown> | null }> = [];
      el.addEventListener('voting', (event) => sessions.push((event as CustomEvent).detail));
      document.body.appendChild(el);
      await waitFor(() => expect(el.querySelector('.excalidraw')).toBeTruthy());
      return { el, sessions };
    };

    it('has methods that reject before the canvas is up', async () => {
      const el = document.createElement(ELEMENT_TAG_NAME) as VotingElement;

      await expect(el.startVoting({ votesPerPerson: 3 })).rejects.toThrow('not ready');
      await expect(el.endVoting()).rejects.toThrow('not ready');
      await expect(el.clearVotingResults()).rejects.toThrow('not ready');
      await expect(el.scrollToElement('x')).rejects.toThrow('not ready');
    });

    it('rejects starting a voting without a votingApi', async () => {
      const { el } = await mount({}, false);

      await waitFor(async () => {
        await expect(el.startVoting({ votesPerPerson: 3 })).rejects.toThrow('not ready');
      });
      document.body.removeChild(el);
    });

    it('starts a voting, announces it as a voting event, ends it and clears it', async () => {
      const { el, sessions } = await mount({ 'user-id': 'kc-1', 'user-name': 'Ada' });

      await waitFor(async () => {
        await el.startVoting({ name: 'Pick one', votesPerPerson: 5, named: true });
        expect(sessions.length).toBeGreaterThan(0);
      });
      expect(sessions.at(-1)!.session).toMatchObject({
        name: 'Pick one',
        votesPerPerson: 5,
        status: 'open',
        named: true,
        myVotes: 0,
      });
      expect(sessions.at(-1)!.session).not.toHaveProperty('tally');

      await expect(el.startVoting({ votesPerPerson: 3 })).rejects.toThrow('already open');

      await el.endVoting();
      expect(sessions.at(-1)!.session).toMatchObject({ status: 'closed', tally: [] });
      await el.endVoting(); // twice is the same as once

      await el.clearVotingResults();
      expect(sessions.at(-1)).toEqual({ session: null });
      await el.clearVotingResults();

      await el.startVoting({ name: 'Third', votesPerPerson: 1 });
      await el.clearVotingResults();
      expect(sessions.at(-1)!.session).toMatchObject({ name: 'Third', status: 'open' }); // an open one stays
      document.body.removeChild(el);
    });

    it('shows a voting that was started elsewhere once it is asked to look again', async () => {
      const { el, sessions } = await mount({ readonly: '' });
      await waitFor(() => el.refreshVoting());
      await el.votingApi!.start({ name: 'Elsewhere', votesPerPerson: 2 });

      await el.refreshVoting();

      expect(sessions.at(-1)!.session).toMatchObject({ name: 'Elsewhere', status: 'open' });
      document.body.removeChild(el);
    });

    it('rejects a number of votes that makes no sense', async () => {
      const { el } = await mount();
      await waitFor(async () => {
        await expect(el.startVoting({ votesPerPerson: 0 })).rejects.toThrow('between 1 and');
      });
      document.body.removeChild(el);
    });

    it('rejects starting, ending and clearing on a read-only canvas, and announces nothing', async () => {
      const { el, sessions } = await mount({ readonly: '' });
      await waitFor(async () => {
        await expect(el.startVoting({ votesPerPerson: 3 })).rejects.toThrow('read-only');
      });
      await expect(el.endVoting()).rejects.toThrow('read-only');
      await expect(el.clearVotingResults()).rejects.toThrow('read-only');

      expect(sessions).toEqual([]);
      document.body.removeChild(el);
    });

    it('lets a viewer scroll to an element, and says when it is not there', async () => {
      const { el } = await mount({ readonly: '' });
      await waitFor(async () => {
        await expect(el.scrollToElement('missing')).rejects.toThrow('not on the board');
      });
      document.body.removeChild(el);
    });
  });

  describe('the first steps of a person (#1310)', () => {
    type Steps = HTMLElement & { controlRect(name: string): DOMRect | null };

    const mount = async (attributes: Record<string, string> = {}) => {
      const el = document.createElement(ELEMENT_TAG_NAME) as Steps;
      for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
      onTestFinished(() => el.remove());
      expect(el.controlRect('sticky')).toBeNull(); // the canvas is not up
      document.body.appendChild(el);
      await waitFor(() => {
        expect(el.querySelector('.LoadingMessage')).toBeNull();
        expect(el.querySelector('canvas.interactive')).toBeTruthy();
      });
      return el;
    };
    /** jsdom has no layout: the buttons get a place by their label, everything else has none. */
    const layOut = (places: Record<string, [number, number, number, number]>) => {
      const spy = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
          return new DOMRect(...(places[this.getAttribute('aria-label') ?? ''] ?? [0, 0, 0, 0]));
        });
      onTestFinished(() => spy.mockRestore());
    };

    it('sends one useraction event, which the host hears outside of the element', async () => {
      const el = await mount();
      const details: unknown[] = [];
      const listen = (event: Event) => details.push((event as CustomEvent).detail);
      document.addEventListener('useraction', listen);
      onTestFinished(() => document.removeEventListener('useraction', listen));

      fireEvent.click(within(el).getByRole('button', { name: 'Sticky note' }));

      await waitFor(() => expect(details).toEqual([{ kind: 'note-added' }]));
    });

    it('offers the introduction with the attribute and sends the introduction event', async () => {
      const el = await mount();
      const heard = vi.fn();
      el.addEventListener('introduction', heard);
      const open = () => fireEvent.click(within(el).getByRole('button', { name: 'Canvas menu' }));
      const item = () => within(el).queryByRole('menuitem', { name: 'Start the introduction' });

      open();
      expect(item()).toBeNull();
      el.setAttribute('introduction', '');
      await waitFor(() => expect(item()).toBeTruthy());
      fireEvent.click(item()!);

      expect(heard).toHaveBeenCalledOnce();
    });

    it('answers where a control is, the zoom buttons as one, and null for one that is not shown', async () => {
      const el = await mount();
      layOut({
        'Sticky note': [300, 700, 34, 34],
        'Zoom out': [400, 700, 34, 34],
        'Zoom in': [480, 702, 34, 34],
        Help: [600, 700, 34, 34],
      });
      const rect = (name: string) => {
        const box = el.controlRect(name);
        return box && [box.x, box.y, box.width, box.height];
      };

      expect(rect('sticky')).toEqual([300, 700, 34, 34]);
      expect(rect('zoom')).toEqual([400, 700, 114, 36]);
      expect(rect('help')).toEqual([600, 700, 34, 34]);
      expect(rect('comments')).toBeNull(); // in the toolbar, but hidden by the layout
      expect(rect('connect')).toBeNull(); // only with two elements selected
      expect(rect('minimap')).toBeNull(); // no name of the contract
    });

    it('has no sticky control for a viewer', async () => {
      const el = await mount({ readonly: '' });
      layOut({ 'Sticky note': [300, 700, 34, 34], 'Zoom in': [480, 700, 34, 34] });

      expect(el.controlRect('sticky')).toBeNull();
      expect(el.controlRect('zoom')).not.toBeNull();
    });
  });
});
