import 'fake-indexeddb/auto';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { act } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ELEMENT_TAG_NAME } from '../element';
import type { ExportFormat, ExportOptions } from '../board-io';
import { fakeVotingApi } from '../facilitation/fake-voting-api';
import type { VotingApi } from '../facilitation/voting';
import { startTestYjsServer, type TestYjsServer } from '../yjs/test-yjs-server';

type CanvasElement = HTMLElement & {
  votingApi: VotingApi | undefined;
  startVoting(options: { name: string; votesPerPerson: number }): Promise<void>;
  insertFile(file: Blob): Promise<number>;
  importFile(file: Blob): Promise<number>;
  exportBoard(format: ExportFormat, options?: ExportOptions): Promise<Blob | null>;
};

interface Stored {
  id: string;
  type: string;
  version: number;
  isDeleted?: boolean;
  customData?: Record<string, unknown>;
}

const scene = (customData?: Record<string, unknown>) =>
  new Blob([
    JSON.stringify({
      type: 'excalidraw',
      version: 2,
      elements: [
        {
          id: 'r1',
          type: 'rectangle',
          x: 0,
          y: 0,
          width: 80,
          height: 40,
          ...(customData ? { customData } : {}),
        },
      ],
    }),
  ]);

describe('a field name through the element (#1379)', () => {
  let server: TestYjsServer;
  beforeAll(async () => {
    server = await startTestYjsServer();
  });
  afterAll(async () => {
    await server.close();
  });
  afterEach(() => document.body.replaceChildren());

  async function mount(board = `field-${crypto.randomUUID()}`) {
    const el = document.createElement(ELEMENT_TAG_NAME) as CanvasElement;
    el.setAttribute('yjs-server-url', server.url);
    el.setAttribute('board-id', board);
    el.votingApi = fakeVotingApi().api;
    let synced = false;
    el.addEventListener('synced', () => (synced = true));
    document.body.appendChild(el);
    await waitFor(() => expect(synced).toBe(true));
    await waitFor(() => expect(el.querySelector('.excalidraw')).toBeTruthy());

    const stored = () =>
      [...server.docOf(board).getMap<Stored>('elements').values()].filter((e) => !e.isDeleted);
    const key = (init: KeyboardEventInit) => {
      const canvas = el.querySelector<HTMLElement>('.excalidraw')!;
      canvas.focus();
      fireEvent.keyDown(canvas, init);
    };
    const selectAll = () => key({ key: 'a', code: 'KeyA', ctrlKey: true, metaKey: true });
    const button = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    const openMenu = () => fireEvent.click(button('elysion-menu'));
    const menuItem = () => within(el).queryByRole('menuitem', { name: 'Field name…' });
    const openDialog = async () => {
      openMenu();
      await waitFor(() => expect(menuItem()!.getAttribute('aria-disabled')).toBeNull());
      fireEvent.click(menuItem()!);
      return within(el).getByRole<HTMLInputElement>('textbox', { name: 'Name' });
    };
    const save = async (name: string) => {
      const input = await openDialog();
      fireEvent.change(input, { target: { value: name } });
      fireEvent.keyDown(input, { key: 'Enter' });
    };
    const exported = async (options?: ExportOptions) =>
      (await el.exportBoard('excalidraw', options))!;
    return {
      el,
      board,
      stored,
      key,
      selectAll,
      button,
      openMenu,
      menuItem,
      openDialog,
      save,
      exported,
    };
  }

  /** A board with one selected rectangle on it. */
  async function withRectangle(customData?: Record<string, unknown>) {
    const canvas = await mount();
    await act(async () => {
      await canvas.el.insertFile(scene(customData));
    });
    await waitFor(() => expect(canvas.stored()).toHaveLength(1));
    canvas.selectAll();
    return canvas;
  }

  const customData = (elements: Stored[]) => elements.map((element) => element.customData);

  it('is written for the others, each change one undo step, and the focus goes back', async () => {
    const { el, stored, button, save, openDialog } = await withRectangle({ other: 1 });

    await save('  Problem / Solution ');
    const named = { other: 1, elysionSlot: 'Problem / Solution' };
    await waitFor(() => expect(customData(stored())).toEqual([named]));
    expect(within(el).queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('.excalidraw'));

    fireEvent.click(button('elysion-undo'));
    await waitFor(() => expect(customData(stored())).toEqual([{ other: 1 }]));
    fireEvent.click(button('elysion-redo'));
    await waitFor(() => expect(customData(stored())).toEqual([named]));

    expect((await openDialog()).value).toBe('Problem / Solution');
    fireEvent.click(within(el).getByRole('button', { name: 'Remove name' }));
    await waitFor(() => expect(customData(stored())).toEqual([{ other: 1 }]));
    fireEvent.click(button('elysion-undo'));
    await waitFor(() => expect(customData(stored())).toEqual([named]));
  });

  it('leaves no custom data when the name was all of it', async () => {
    const { el, stored, openDialog, exported, button } = await withRectangle({
      elysionSlot: 'Goal',
    });

    await openDialog();
    fireEvent.click(within(el).getByRole('button', { name: 'Remove name' }));

    await waitFor(() => expect(customData(stored())).toEqual([undefined]));
    const file = JSON.parse(await (await exported()).text()) as { elements: Stored[] };
    expect(file.elements[0]).not.toHaveProperty('customData');
    fireEvent.click(button('elysion-undo'));
    await waitFor(() => expect(customData(stored())).toEqual([{ elysionSlot: 'Goal' }]));
  });

  it('survives a reload, an export and import, a selection as a template and a duplicate', async () => {
    const first = await withRectangle();
    await first.save('Goal');
    const goal = { elysionSlot: 'Goal' };
    await waitFor(() => expect(customData(first.stored())).toEqual([goal]));
    const whole = await first.exported();
    const selection = await first.exported({ selectionOnly: true });

    first.key({ key: 'd', code: 'KeyD', ctrlKey: true, metaKey: true });
    await waitFor(() => expect(customData(first.stored())).toEqual([goal, goal]));

    first.el.remove();
    const reloaded = await mount(first.board);
    await waitFor(async () => {
      const file = JSON.parse(await (await reloaded.exported()).text()) as { elements: Stored[] };
      expect(customData(file.elements)).toEqual([goal, goal]);
    });
    reloaded.el.remove();

    for (const file of [whole, selection]) {
      const other = await mount();
      await act(async () => {
        await other.el.importFile(file);
      });
      await waitFor(() => expect(customData(other.stored())).toEqual([goal]));
      other.el.remove();
    }
  });

  it('survives copy and paste', async () => {
    const { stored, el } = await withRectangle({ elysionSlot: 'Goal' });
    const data = new Map<string, string>();
    const clipboardData = {
      setData: (type: string, value: string) => void data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      items: [],
      types: ['text/plain'],
      files: [],
    };
    // jsdom has neither; Excalidraw pastes only where the pointer is over its canvas.
    document.elementFromPoint = () => el.querySelector('canvas');
    const clipboard = (type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: clipboardData });
      el.querySelector<HTMLElement>('.excalidraw')!.focus();
      fireEvent(el.querySelector('.excalidraw')!, event);
    };

    clipboard('copy');
    await waitFor(() => expect(data.size).toBeGreaterThan(0));
    clipboard('paste');

    await waitFor(() =>
      expect(customData(stored())).toEqual([{ elysionSlot: 'Goal' }, { elysionSlot: 'Goal' }]),
    );
  });

  it('is not offered to a viewer, and says what to select', async () => {
    const { el, openMenu, menuItem } = await mount();
    openMenu();
    expect(menuItem()!.getAttribute('aria-disabled')).toBe('true');
    expect(within(el).getByText('Select one shape, frame or text')).toBeTruthy();

    el.setAttribute('readonly', '');
    await waitFor(() => expect(menuItem()).toBeNull());
  });

  it('is disabled with the reason during a voting', async () => {
    const { el, openMenu, menuItem } = await withRectangle();

    await act(() => el.startVoting({ name: 'Pick', votesPerPerson: 3 }));
    openMenu();

    await waitFor(() => expect(menuItem()!.getAttribute('aria-disabled')).toBe('true'));
    const note = menuItem()!.getAttribute('aria-describedby')!;
    expect(document.getElementById(note)!.textContent).toContain('Pick');
  });

  it('writes nothing and says why when the right to edit is lost meanwhile', async () => {
    const { el, stored, openDialog } = await withRectangle();
    const input = await openDialog();
    fireEvent.change(input, { target: { value: 'Goal' } });

    await act(() => el.startVoting({ name: 'Pick', votesPerPerson: 3 }));
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(within(el).getByRole('alert').textContent).toContain('Pick');

    el.setAttribute('readonly', '');
    await waitFor(() => {
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(within(el).getByRole('alert').textContent).toMatch(/read-only/i);
    });
    expect(customData(stored())).toEqual([undefined]);
  });

  it('writes nothing and says why when somebody deleted the element meanwhile', async () => {
    const { el, board, openDialog, exported } = await withRectangle();
    const input = await openDialog();
    fireEvent.change(input, { target: { value: 'Goal' } });
    const elements = server.docOf(board).getMap<Stored>('elements');
    const [element] = [...elements.values()];

    elements.set(element.id, { ...element, isDeleted: true, version: element.version + 1 });

    // Not before the deletion has arrived: Enter would still find the element.
    await waitFor(async () => expect(await exported()).toBeNull());
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(within(el).getByRole('alert').textContent).toContain('deleted');
    expect(elements.get(element.id)!.customData).toBeUndefined();
  });
});
