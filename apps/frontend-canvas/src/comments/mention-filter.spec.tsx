import { fireEvent, waitFor, within } from '@testing-library/dom';
import { describe, expect, it } from 'vitest';
import { startTestYjsServer } from '../yjs/test-yjs-server';
import '../element';
import { addReply, addThread, deleteMessage, readThreads } from './comments';

/** The filter on the threads that mention me (#1120), through the element: its attributes, the markers and the document. */
describe('elysion-canvas: the mention filter', () => {
  const bob = { id: 'u-bob', name: 'Bob' };

  async function mount() {
    const server = await startTestYjsServer();
    const board = `mentions-${crypto.randomUUID()}`;
    const el = document.createElement('elysion-canvas');
    el.setAttribute('board-id', board);
    el.setAttribute('yjs-server-url', server.url);
    el.setAttribute('user-id', 'sub-ann');
    el.setAttribute('member-id', 'm-ann');
    document.body.appendChild(el);
    const doc = server.docOf(board);
    await waitFor(() => expect(doc.getMap('session').has('comments')).toBe(true));
    const ui = within(el);
    const mine = addThread(doc, { x: 0, y: 0 }, 'For you @{m-ann}', bob, 1);
    const other = addThread(doc, { x: 50, y: 50 }, 'Not for you', bob, 2);
    const marker = (id: string) => el.querySelector<HTMLElement>(`[data-comment-marker="${id}"]`)!;
    await waitFor(() => expect(marker(other)).toBeTruthy());
    const filter = () => ui.queryByRole('button', { name: /^Mentions me/ });
    const card = (id: string) => el.querySelector<HTMLElement>(`[data-comment-thread="${id}"]`)!;
    const close = async () => {
      el.remove();
      await server.close();
    };
    return { el, ui, doc, mine, other, marker, filter, card, close };
  }

  const pressed = (button: HTMLElement | null) => button?.getAttribute('aria-pressed');

  it('turns off for a marker whose thread it would hide, also a second time, and on reopening', async () => {
    const { ui, mine, other, marker, filter, card, close } = await mount();
    fireEvent.click(marker(mine));
    await waitFor(() => expect(filter()?.textContent).toBe('Mentions me (1)'));
    fireEvent.click(filter()!);
    expect(card(other).hidden).toBe(true);

    // A marker of a thread that stays in the list leaves the filter on.
    fireEvent.click(marker(mine));
    expect(pressed(filter())).toBe('true');

    fireEvent.click(marker(other));
    await waitFor(() => expect(card(other).hidden).toBe(false));
    expect(pressed(filter())).toBe('false');

    fireEvent.click(filter()!);
    expect(card(other).hidden).toBe(true);
    fireEvent.click(marker(other)); // the same thread again
    await waitFor(() => expect(card(other).hidden).toBe(false));

    fireEvent.click(filter()!);
    fireEvent.click(ui.getByRole('button', { name: 'Close the comments' }));
    fireEvent.click(marker(mine));
    await waitFor(() => expect(pressed(filter())).toBe('false'));
    await close();
  });

  it('scrolls to the thread of the marker once the filter no longer hides it', async () => {
    const { mine, other, marker, filter, card, close } = await mount();
    const scrolled: { id: string | undefined; hidden: boolean }[] = [];
    // jsdom has no scrollIntoView.
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push({ id: this.dataset['commentThread'], hidden: this.hasAttribute('hidden') });
    };
    try {
      fireEvent.click(marker(mine));
      await waitFor(() => expect(filter()).toBeTruthy());
      fireEvent.click(filter()!);
      scrolled.length = 0;

      fireEvent.click(marker(other));

      await waitFor(() => expect(card(other).hidden).toBe(false));
      await waitFor(() => expect(scrolled).toEqual([{ id: other, hidden: false }]));
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
      await close();
    }
  });

  it('turns off when the thread opened from its marker loses the mention', async () => {
    const { doc, mine, marker, filter, card, close } = await mount();
    fireEvent.click(marker(mine));
    await waitFor(() => expect(filter()).toBeTruthy());
    fireEvent.click(filter()!);
    fireEvent.click(marker(mine));
    addThread(doc, { x: 90, y: 90 }, 'Also @{sub-ann}', bob, 3);
    await waitFor(() => expect(filter()?.textContent).toBe('Mentions me (2)'));

    const thread = readThreads(doc).find((candidate) => candidate.id === mine)!;
    addReply(doc, mine, 'Stays', bob, 4);
    deleteMessage(doc, mine, thread.messages[0].id);

    await waitFor(() => expect(card(mine).hidden).toBe(false));
    expect(pressed(filter())).toBe('false');
    await close();
  });

  it('turns off for a new comment that it would hide', async () => {
    const { el, ui, mine, marker, filter, close } = await mount();
    fireEvent.click(marker(mine));
    await waitFor(() => expect(filter()).toBeTruthy());
    fireEvent.click(filter()!);
    fireEvent.click(ui.getByRole('button', { name: 'New comment' }));
    const canvas = el.querySelector('canvas.interactive')!;
    fireEvent(canvas, new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    fireEvent(canvas, new MouseEvent('pointerup', { bubbles: true, button: 0 }));
    fireEvent.change(await ui.findByPlaceholderText(/^Write a comment/), {
      target: { value: 'Mentions nobody' },
    });
    fireEvent.click(ui.getByRole('button', { name: 'Comment' }));

    await waitFor(() => expect(pressed(filter())).toBe('false'));
    expect(ui.getByText('Mentions nobody').closest('li[data-comment-thread][hidden]')).toBeNull();
    await close();
  });
});
