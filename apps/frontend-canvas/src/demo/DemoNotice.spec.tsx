import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DOCS_URL } from './DemoHeader';
import { DemoNotice, NOTICE_SEEN_STORAGE_KEY } from './DemoNotice';
import type { DemoStorage } from './voting-api';

function memoryStorage(): DemoStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

function visit(storage: DemoStorage | null, locale: 'en' | 'de' = 'en') {
  const store = (key: string, value: string) => storage?.setItem(key, value);
  return render(<DemoNotice locale={locale} storage={storage} store={store} />);
}

beforeAll(() => {
  // jsdom has no modal dialogs. A browser closes one on Escape and reports both ways with `close`.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('DemoNotice', () => {
  it('opens on the first visit as a modal named after its title, with the button focused', async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    const view = visit(memoryStorage());

    expect(showModal).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'This is a demo' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Documentation' }).getAttribute('href')).toBe(DOCS_URL);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Got it' }));
    const result = await axe.run(view.container, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(result.violations).toEqual([]);
  });

  it('is remembered once it is closed and does not open again', () => {
    const storage = memoryStorage();
    visit(storage);

    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(storage.getItem(NOTICE_SEEN_STORAGE_KEY)).toBe('yes');
    cleanup();
    visit(storage);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('can be closed when there is no storage', () => {
    visit(null);

    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('follows the language of the page', () => {
    const view = visit(null);

    view.rerender(<DemoNotice locale="de" storage={null} store={() => {}} />);

    expect(screen.getByRole('dialog', { name: 'Das ist eine Demo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verstanden' })).toBeTruthy();
  });
});
