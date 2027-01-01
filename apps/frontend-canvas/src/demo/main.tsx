/** The static demo (`build:demo`): `<elysion-canvas>` on the board server inside the browser, images off. */
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import '@elysion/design-tokens/tokens.css';
import { ELEMENT_TAG_NAME } from '../element';
import { parseLocale } from '../i18n';
import { LOCAL_BOARD_RESET_EVENT, LocalBoardSocket } from '../local/local-board-socket';
import { parseTheme } from '../useResolvedTheme';
import type { DemoCanvas } from './canvas';
import './demo.css';
import { DemoPage, LOCALE_STORAGE_KEY, THEME_STORAGE_KEY } from './DemoPage';
import { exampleScene } from './example-board';
import { SEEDED_STORAGE_KEY, seedOnFirstVisit } from './seed';
import { demoVotingApi, VOTING_STORAGE_KEY, type DemoStorage } from './voting-api';

const BOARD_ID = 'demo';

function browserStorage(): DemoStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null; // blocked
  }
}

const storage = browserStorage();
const store = (key: string, value: string) => {
  try {
    storage?.setItem(key, value);
  } catch {
    // Full or blocked: the choice lasts as long as the page.
  }
};

const theme =
  parseTheme(storage?.getItem(THEME_STORAGE_KEY) ?? null) ??
  (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const locale = parseLocale(
  storage?.getItem(LOCALE_STORAGE_KEY) ?? (navigator.language.startsWith('de') ? 'de' : 'en'),
);

const canvas = document.createElement(ELEMENT_TAG_NAME) as HTMLElement &
  DemoCanvas & { webSocketImpl: typeof WebSocket; votingApi: ReturnType<typeof demoVotingApi> };
canvas.setAttribute('board-id', BOARD_ID);
canvas.setAttribute('can-moderate', '');
canvas.webSocketImpl = LocalBoardSocket;
canvas.votingApi = demoVotingApi(storage);
canvas.addEventListener(
  'synced',
  () =>
    void seedOnFirstVisit(
      canvas,
      () => exampleScene(parseLocale(canvas.getAttribute('locale'))),
      storage,
    ),
  { once: true },
);

// The board was reset, here or in another tab: start over.
let resetting = false;
window.addEventListener(LOCAL_BOARD_RESET_EVENT, () => {
  if (!resetting) location.reload();
});
const reset = async () => {
  resetting = true;
  storage?.removeItem(SEEDED_STORAGE_KEY);
  storage?.removeItem(VOTING_STORAGE_KEY);
  await LocalBoardSocket.reset(BOARD_ID);
  location.reload();
};

const header = document.getElementById('demo-header');
const board = document.getElementById('demo-board');
if (!header || !board) throw new Error('Missing #demo-header or #demo-board');

// The header listens before the canvas is attached, so that it misses no event.
flushSync(() =>
  createRoot(header).render(
    <DemoPage
      canvas={canvas}
      initialTheme={theme}
      initialLocale={locale}
      storage={storage}
      store={store}
      onReset={() => void reset()}
    />,
  ),
);
board.append(canvas);
