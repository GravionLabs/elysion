import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { CanvasError, localized } from './canvas-error';
import { addItem, MAX_AGENDA_ITEMS, renameItem } from './facilitation/agenda';
import { extendTimer, MAX_TIMER_MS, startTimer } from './facilitation/timer';
import { de, en, type Messages } from './i18n';

/** Every text of an error a person can see (the banner of the host, a dialog of the canvas). A new one is added here. */
const ERROR_TEXTS = [
  'errorReadOnly',
  'errorVotingOpen',
  'errorBusy',
  'errorNotReady',
  'errorNotOnBoard',
  'errorNotOnBoardPerson',
  'errorPresenterBusy',
  'errorNotPresenter',
  'errorNotExcalidraw',
  'errorAgendaFull',
  'errorAgendaTitle',
  'errorTimerDuration',
  'errorTimerExtension',
  'errorVotesPerPerson',
  'errorVotingElements',
  'errorImageNotStored',
  'errorImageNotLoaded',
  'errorImageWaiting',
  'pdfNeedsImages',
  'pdfEncrypted',
  'pdfTooLarge',
  'pdfInvalid',
  'csvUnknown',
  'csvEmpty',
  'csvTooMany',
  'imageTypeNotSupported',
  'imageTooLarge',
  'imageUnreadable',
  'libraryNotAllowed',
  'libraryFailed',
  'commentTooLong',
  'commentTooMany',
  'commentFailed',
] as const satisfies readonly (keyof Messages)[];

/** English texts that are thrown where no person reads them, with why. A new `new Error('…')` is translated or listed here. */
const UNSEEN: Record<string, string> = {
  'A PDF needs at least one page.': 'export: the host says that the export failed',
  'A connector needs two different elements.': 'the callers check this before',
  'Both elements of a connector have to be on the board.': 'the callers check this before',
  'A connector can only join shapes, images, frames and text.': 'the callers check this before',
  'The file could not be read.': 'caught: an image or a PDF says its own text',
  'The image could not be read.': 'caught: the canvas says imageUnreadable',
  'A canvas could not be made for the image.': 'caught: the canvas says imageUnreadable',
  'The image could not be converted.': 'caught: the canvas says imageUnreadable',
  'The device storage failed.': 'caught: `WaitingImages` works on without the device',
  'The connection to the board server failed.': 'the `error` event: the host shows a status',
  'Could not get a token for the board.': 'the `error` event: the host shows a status',
  'The server could not serve the board.': 'the `error` event: the host shows a status',
  'The board could not be removed.': 'reset of the local board: the host says that it failed',
  'The board could not be read.': 'the stored boards: the demo backend logs it and answers 500',
  'The board could not be stored.': 'the stored boards: the demo backend logs it and answers 500',
  'The board could not be opened.': 'the stored boards: the demo backend logs it and answers 500',
  'Missing #root element': 'the development page',
  'Missing #demo-header or #demo-board': 'the demo page: only a broken `demo.html` lacks them',
};

/** Test helpers: the fakes of the two servers. */
const HELPERS = ['./facilitation/fake-voting-api.ts', './yjs/test-yjs-server.ts'];

const sources = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.spec.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** A text written into an error, or into the failure report of the websocket client. */
const FIXED_TEXT =
  /(?:\b\w*Error\(|#reportFailure\(|asError\([^,()]+,)\s*(?:reader\.error \?\? new Error\()?(['"`])((?:(?!\1)[^\\\n]|\\.)+)\1/g;

const textOf = (messages: Messages, key: (typeof ERROR_TEXTS)[number]): string => {
  const text = messages[key] as string | ((value: number) => string);
  return typeof text === 'string' ? text : text(3);
};

describe('the error texts a person can see', () => {
  it.each(ERROR_TEXTS)('%s has a German text', (key) => {
    expect(textOf(de, key).trim()).not.toBe('');
    expect(textOf(de, key)).not.toBe(textOf(en, key));
  });

  it('include every text of the dictionary that is named an error', () => {
    const named = Object.keys(en).filter((key) => key.startsWith('error'));
    expect(ERROR_TEXTS).toEqual(expect.arrayContaining(named));
  });

  it('are not written into the code in English', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    const found = Object.entries(sources)
      .filter(([path]) => !HELPERS.includes(path) && path !== './i18n.tsx')
      .flatMap(([path, code]) =>
        [...code.matchAll(FIXED_TEXT)].map((match) => ({ path, text: match[2] })),
      )
      .filter(({ text }) => text.includes(' ') && !(text in UNSEEN));
    expect(found).toEqual([]);
  });
});

/** What the changes of the board's shared state throw, as the canvas hands it to the host. */
function thrown(run: () => unknown): { english: string; german: string } {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(CanvasError);
    return { english: (error as Error).message, german: localized(error, de).message };
  }
  throw new Error('nothing was thrown');
}

describe('CanvasError', () => {
  const starter = { id: 'u', name: 'U' };

  it('is an English RangeError until it is localized', () => {
    const error = new CanvasError((t) => t.errorAgendaTitle);
    expect(error).toBeInstanceOf(RangeError);
    expect(error.message).toBe(en.errorAgendaTitle);
    expect(localized(error, de)).toMatchObject({ message: de.errorAgendaTitle, cause: error });
  });

  it('leaves another error as it is, and wraps what is not one', () => {
    const other = new Error('words of the host');
    expect(localized(other, de)).toBe(other);
    expect(localized('boom', de).message).toBe('boom');
  });

  it('says the refusals of the agenda in German', () => {
    const full = Array.from({ length: MAX_AGENDA_ITEMS }, (_, i) => i).reduce(
      (items, i) => addItem(items, String(i), 'x'),
      [] as ReturnType<typeof addItem>,
    );
    expect(thrown(() => addItem(full, 'more', 'x')).german).toBe(
      de.errorAgendaFull(MAX_AGENDA_ITEMS),
    );
    expect(thrown(() => addItem([], 'a', ' ')).german).toBe(de.errorAgendaTitle);
    expect(thrown(() => renameItem([], 'a', '')).german).toBe(de.errorAgendaTitle);
  });

  it('says the refusals of the timer in German', () => {
    const doc = new Y.Doc();
    expect(thrown(() => startTimer(doc, 0, starter)).german).toBe(
      de.errorTimerDuration(MAX_TIMER_MS),
    );
    expect(thrown(() => extendTimer(doc, -1)).german).toBe(de.errorTimerExtension(MAX_TIMER_MS));
  });
});
