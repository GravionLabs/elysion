import { type Locator, type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  canvasSynced,
  createBoard,
  deleteBoardsNamed,
  elementCount,
  emailOf,
  login,
  openBoard,
  openBoardList,
  openBoardMenu,
} from './helpers.js';

/**
 * Visual regression (#969): screenshot comparisons of the board list (empty and filled), the New board dialog, a board with the
 * top bar and its menus, and the share dialog, in the light and the dark theme; and of the facilitation UI (#1109): the top bar
 * with a running timer, the results of a voting, the agenda panel, the comments panel with a thread and the History panel, light
 * and dark, and the agenda panel in German. The baselines are in `visual.spec.ts-snapshots/`;
 * update them with `pnpm test:visual:update` and look at the changed images in review.
 *
 * Fixed data: a room of its own (so the list holds only what this test makes), boards with fixed names, an empty canvas (the
 * canvas drawings are not compared pixel by pixel). Animations are switched off (`animations: 'disabled'`, reduced motion) and
 * what changes per board (the dates of the cards, the previews) is masked. What depends on the other specs of the run or
 * on the stack is fixed or masked too: the counts of the sidebar and the avatar color (derived from the Keycloak user id) are
 * masked, the hint about the sample board (#960) is dismissed, and the person keeps at least one board outside the room (the
 * sample board, or one this spec makes), so the empty room shows "No boards in this room yet", not the first-run "No boards yet".
 * The facilitation screenshots are of the part alone (the top bar, the panel, the dialog). The timer is started by a page whose
 * clock stands still, so it shows its full length; the planned end of the agenda, the times of the comments and the time and
 * size of a version are replaced by fixed texts (a mask would be as wide as the text it hides); the preview picture of a version is masked.
 */
test.describe.configure({ mode: 'serial' });
// The baselines are Chromium's; Firefox and WebKit render text differently (#968).
test.skip(({ browserName }) => browserName !== 'chromium', 'baselines are Chromium only');

const ROOM = 'E2E visual room';
const BOARD_A = 'E2E visual board';
const BOARD_B = 'E2E visual second board';
const BOARD_OUTSIDE = 'E2E visual board outside the room';
const BOARD_WORKSHOP = 'E2E visual workshop';
const BOARD_HISTORY = 'E2E visual history';
/** Longer than the narrowest results dialog, which grows for it, and not longer than the 60 characters a label keeps. */
const NOTE_TEXT = 'Pairing made the release smooth, and the review was quick';
/** A note of the Welcome to Elysion template in a 1280x800 window (`collaboration.spec.ts`). */
const FIRST_NOTE = { x: 510, y: 370 };
const THEMES = ['light', 'dark'] as const;

let a: Page;
let workshopUrl: string;
let historyUrl: string;

/**
 * What changes from run to run on every screen: the counts of the sidebar (the other specs' boards) and the color of the
 * person's avatar (derived from the Keycloak user id, which is new on every fresh stack).
 */
const counts = (page: Page): Locator[] => [
  page.getByRole('navigation', { name: 'Rooms' }).locator('.entry-count'),
  page.locator('.user-avatar, .presence .avatar'),
];

/** ... and on a filled list also the dates and the previews (the thumbnail, or a tint derived from the board id). */
const volatile = (page: Page): Locator[] => [
  ...counts(page),
  page.locator('.board-date'),
  page.locator('.board-preview'),
];

/** The board list has loaded: it shows its search, or the first-run empty list. */
async function listReady(page: Page): Promise<void> {
  await expect(
    page
      .getByRole('searchbox', { name: 'Search boards' })
      .or(page.getByRole('heading', { name: 'No boards yet' })),
  ).toBeVisible();
}

async function setTheme(page: Page, theme: (typeof THEMES)[number]): Promise<void> {
  await page.evaluate((value) => localStorage.setItem('elysion.theme', value), theme);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

/** A screenshot of one part of the page (a panel, a dialog, the top bar). */
const partShot = (part: Locator, name: string, mask: Locator[] = []) =>
  expect(part).toHaveScreenshot(`${name}.png`, {
    animations: 'disabled',
    caret: 'hide',
    mask,
    maxDiffPixelRatio: 0.002,
  });

/** Opens the agenda panel with the button of the top bar, which reads the same in German. */
async function openAgenda(page: Page): Promise<Locator> {
  await page.getByRole('banner').getByRole('button', { name: 'Agenda', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Agenda' });
  await expect(panel.getByRole('listitem')).toHaveCount(2);
  // "Planned end" counts from now: "Total: 20 min · Planned end: <time>".
  await panel.locator('.elysion-agenda__total').evaluate((total) => {
    total.textContent = (total.textContent ?? '').replace(/\d{1,2}:\d{2}(\s[AP]M)?/, '10:00');
  });
  // The focus moves into the panel; take it out, so that no focus ring is part of the picture.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(0, 0);
  return panel;
}

/** Waits until the template cards in view have drawn their pictures (a card out of view draws none yet). */
async function previewsDrawn(page: Page): Promise<void> {
  const previews = page.locator('app-template-preview');
  await expect(previews.first()).toBeAttached();
  await expect
    .poll(() =>
      previews.evaluateAll(async (hosts) => {
        const drawn = await Promise.all(
          hosts.map(
            (host) =>
              new Promise<boolean>((resolve) => {
                const observer = new IntersectionObserver(([entry]) => {
                  observer.disconnect();
                  const image = host.querySelector('img');
                  resolve(!entry?.isIntersecting || (!!image?.complete && image.naturalWidth > 0));
                });
                observer.observe(host.parentElement ?? host);
              }),
          ),
        );
        return drawn.every(Boolean);
      }),
    )
    .toBe(true);
}

const shot = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`${name}.png`, {
    animations: 'disabled',
    caret: 'hide',
    mask: counts(page),
    maxDiffPixelRatio: 0.002,
  });

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  await a.emulateMedia({ reducedMotion: 'reduce' });
  await openBoardList(a);
  // The first load asks for the sample board (#960); the second one lists it and reads its hint, when this login made it.
  await listReady(a);
  await openBoardList(a);
  await listReady(a);
  const hint = a.getByRole('complementary', { name: 'Getting started' });
  if (await hint.isVisible()) await hint.getByRole('button', { name: 'Dismiss' }).click();
  // A person without any board sees the first-run empty list, not the empty room: keep one board outside the room.
  if (await a.getByRole('heading', { name: 'No boards yet' }).isVisible()) {
    await createBoard(a, BOARD_OUTSIDE);
    await openBoardList(a);
  }
  await a.getByRole('button', { name: '+ New room' }).click();
  await a.getByRole('textbox', { name: 'Room name' }).fill(ROOM);
  await a.getByRole('button', { name: 'Create', exact: true }).click();
  await a
    .getByRole('navigation', { name: 'Rooms' })
    .getByRole('link', { name: new RegExp(ROOM) })
    .click();
});

test.afterAll(async () => {
  if (a) {
    await a.evaluate(() => localStorage.setItem('elysion.theme', 'light'));
    await openBoardList(a);
    await listReady(a);
    await deleteBoardsNamed(a, BOARD_OUTSIDE);
    const room = a.getByRole('navigation', { name: 'Rooms' }).getByRole('link', { name: ROOM });
    if (await room.count()) {
      await room.click();
      await deleteBoardsNamed(a, BOARD_A);
      await deleteBoardsNamed(a, BOARD_B);
      await deleteBoardsNamed(a, BOARD_WORKSHOP);
      await deleteBoardsNamed(a, BOARD_HISTORY);
      await a.getByRole('button', { name: 'Delete room' }).click();
      await a.getByRole('alertdialog').getByRole('button', { name: 'Delete room' }).click();
    }
  }
  await a?.context().close();
});

for (const theme of THEMES) {
  test(`the board list and the New board dialog, ${theme}`, async () => {
    await openBoardList(a);
    await a
      .getByRole('navigation', { name: 'Rooms' })
      .getByRole('link', { name: new RegExp(ROOM) })
      .click();
    await setTheme(a, theme);
    // The room is the one that was open last, so the list opens on it again.
    await expect(a.getByRole('button', { name: 'Delete room' })).toBeVisible();
    await expect(a.getByText(BOARD_A, { exact: true })).toHaveCount(0);
    await expect(a.getByRole('main')).toHaveScreenshot(`board-list-empty-${theme}.png`, {
      animations: 'disabled',
      caret: 'hide',
      mask: counts(a),
      maxDiffPixelRatio: 0.002,
    });

    await a
      .getByRole('button', { name: /New board/ })
      .first()
      .click();
    await a.getByRole('textbox', { name: 'Board name' }).fill(BOARD_A);
    await expect(a.getByRole('dialog')).toBeVisible();
    await previewsDrawn(a);
    await shot(a, `new-board-dialog-${theme}`);
    await a.getByRole('button', { name: 'Create' }).click();
    await expect(a).toHaveURL(/\/board\/[0-9a-f-]+$/);
    await expect(a.getByText('Connected', { exact: true })).toBeVisible();
    await canvasSynced(a);

    // The board page: the top bar and the menus; the board is empty, canvas drawings are not compared.
    await shot(a, `board-${theme}`);
    await openBoardMenu(a);
    await shot(a, `board-menu-${theme}`);
    await a.keyboard.press('Escape');
    await a.getByRole('button', { name: /^Share/ }).click();
    await expect(a.getByRole('dialog')).toBeVisible();
    const members = a.getByRole('dialog').getByRole('region', { name: 'Members' });
    await expect(members.getByText(emailOf(USER_A))).toBeVisible();
    await shot(a, `share-dialog-${theme}`);
    await a.keyboard.press('Escape');

    // The filled list: two boards in the room; the dates and the previews are masked.
    await openBoardList(a);
    await a
      .getByRole('navigation', { name: 'Rooms' })
      .getByRole('link', { name: new RegExp(ROOM) })
      .click();
    await expect(a.getByText(BOARD_A, { exact: true }).first()).toBeVisible();
    if ((await a.getByText(BOARD_B, { exact: true }).count()) === 0) {
      await createBoard(a, BOARD_B);
      await openBoardList(a);
      await a
        .getByRole('navigation', { name: 'Rooms' })
        .getByRole('link', { name: new RegExp(ROOM) })
        .click();
    }
    await expect(a.getByText(BOARD_B, { exact: true }).first()).toBeVisible();
    await expect(a.getByRole('main')).toHaveScreenshot(`board-list-filled-${theme}.png`, {
      animations: 'disabled',
      caret: 'hide',
      mask: volatile(a),
      maxDiffPixelRatio: 0.002,
    });

    // Leave the room empty for the next theme.
    await deleteBoardsNamed(a, BOARD_A);
    await deleteBoardsNamed(a, BOARD_B);
  });
}

test('a board with a comment thread, an agenda and an ended voting, and one with a version', async () => {
  await openBoardList(a);
  await a
    .getByRole('navigation', { name: 'Rooms' })
    .getByRole('link', { name: new RegExp(ROOM) })
    .click();
  await expect(a.getByRole('button', { name: 'Delete room' })).toBeVisible();
  workshopUrl = await createBoard(a, BOARD_WORKSHOP, 'Welcome to Elysion');
  // The template is applied by this browser.
  await expect.poll(() => elementCount(a)).toBeGreaterThan(0);
  await openBoard(a, workshopUrl);
  await a.mouse.dblclick(FIRST_NOTE.x, FIRST_NOTE.y);
  await a.keyboard.type(NOTE_TEXT);
  await a.keyboard.press('Escape');
  await a.mouse.click(1255, 300);

  await a.getByTestId('elysion-tool-comments').click();
  await expect(a.getByText('Click an element or a point')).toBeVisible();
  // The second note: the open panel has moved the canvas left by half of what it covers (#1423).
  await a.mouse.click(590, 370);
  const comments = a.getByRole('complementary', { name: 'Comments' });
  await comments.getByPlaceholder(/^Write a comment/).fill('Is this the right order?');
  await comments.getByRole('button', { name: 'Comment', exact: true }).click();
  await comments.getByPlaceholder('Reply…').fill('Yes, the oldest first.');
  await comments.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(comments.getByText('Yes, the oldest first.')).toBeVisible();

  await openBoard(a, workshopUrl);
  await a.getByRole('banner').getByRole('button', { name: 'Agenda', exact: true }).click();
  const agenda = a.getByRole('complementary', { name: 'Agenda' });
  for (const [index, item] of ['Warm-up', 'Collect ideas'].entries()) {
    await agenda.getByRole('textbox', { name: 'New item' }).fill(item);
    await agenda.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(agenda.getByRole('listitem')).toHaveCount(index + 1);
  }

  await openBoard(a, workshopUrl);
  await a.getByRole('button', { name: /^Voting/ }).click();
  await a.getByRole('textbox', { name: 'Name' }).fill('Next steps');
  await a.getByRole('button', { name: '3', exact: true }).click();
  await expect(a.getByRole('textbox', { name: 'Votes per person' })).toHaveValue('3');
  await a.getByRole('textbox', { name: 'Votes per person' }).fill('1');
  await expect(a.getByRole('textbox', { name: 'Votes per person' })).toHaveValue('1');
  await a.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(a.getByRole('button', { name: /^Voting/ })).toContainText('1 left');
  await a.mouse.click(FIRST_NOTE.x, FIRST_NOTE.y);
  // One person on the board: their last vote ends the voting.
  await expect(a.getByRole('dialog', { name: /^Results/ })).toContainText('1 vote in total.');

  await openBoardList(a);
  await a
    .getByRole('navigation', { name: 'Rooms' })
    .getByRole('link', { name: new RegExp(ROOM) })
    .click();
  await expect(a.getByRole('button', { name: 'Delete room' })).toBeVisible();
  historyUrl = await createBoard(a, BOARD_HISTORY);
  await a.keyboard.press('Alt+h');
  const history = a.getByRole('complementary', { name: 'History' });
  await history.getByRole('button', { name: 'Save version' }).click();
  await history.getByRole('textbox', { name: 'Version name (optional)' }).fill('Before the break');
  await a.keyboard.press('Enter');
  await expect(history.getByText('Before the break')).toBeVisible();
  await openBoardList(a);
});

for (const theme of THEMES) {
  test(`the voting result, the comments, the agenda and the history, ${theme}`, async () => {
    await openBoard(a, workshopUrl);
    await setTheme(a, theme);
    await expect(a.getByText('Connected', { exact: true })).toBeVisible();

    await a.getByRole('button', { name: /^Results/ }).click();
    const results = a.getByRole('dialog', { name: /^Results/ });
    await expect(results).toContainText(NOTE_TEXT);
    await a.mouse.move(0, 0);
    await partShot(results, `voting-results-${theme}`);
    await results.getByRole('button', { name: 'Close the results' }).click();

    await a.getByTestId('elysion-tool-comments').click();
    const comments = a.getByRole('complementary', { name: 'Comments' });
    await expect(comments.getByText('Yes, the oldest first.')).toBeVisible();
    await comments.locator('time').evaluateAll((times) => {
      for (const time of times) time.textContent = 'Jan 1, 2026, 10:00 AM';
    });
    await a.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await a.mouse.move(0, 0);
    await partShot(comments, `comments-panel-${theme}`);

    await openBoard(a, workshopUrl);
    await partShot(await openAgenda(a), `agenda-panel-${theme}`);

    await openBoard(a, historyUrl);
    await a.keyboard.press('Alt+h');
    const history = a.getByRole('complementary', { name: 'History' });
    await expect(history.getByText('Before the break')).toBeVisible();
    await expect(history.getByText('Loading', { exact: false })).toHaveCount(0);
    // The preview has arrived: its picture, or the text that says there is none.
    await expect(
      history.locator('.elysion-history__preview').locator('img, span:not(:empty)'),
    ).toBeVisible();
    // The time and the size differ from run to run: "<time> · by dev1 · <size>".
    await history.locator('.elysion-history__meta').evaluateAll((lines) => {
      for (const line of lines) {
        const parts = (line.textContent ?? '').split(' · ');
        parts[0] = '10:00 AM';
        parts[parts.length - 1] = '1 KB';
        line.textContent = parts.join(' · ');
      }
    });
    await a.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await a.mouse.move(0, 0);
    await partShot(history, `history-panel-${theme}`, [
      history.locator('.elysion-history__preview'),
    ]);
    await openBoardList(a);
  });
}

test('the top bar with a running timer, light and dark', async ({ browser }) => {
  // A page of its own with a clock that stands still: the timer it starts shows its full length for as long as it runs.
  const timed = await login(browser, USER_A);
  try {
    const now = new Date();
    await timed.clock.setFixedTime(now);
    // The timer is counted on the server's time (#1112), which does not stand still: answer the token request with the
    // page's time, so that there is no difference to correct.
    await timed.route('**/api/realtime/token', async (route) => {
      const response = await route.fetch();
      const token = (await response.json()) as Record<string, unknown>;
      await route.fulfill({ response, json: { ...token, serverTime: now.getTime() } });
    });
    await timed.emulateMedia({ reducedMotion: 'reduce' });
    await openBoard(timed, workshopUrl);
    await timed.getByRole('button', { name: /^Timer/ }).click();
    await timed.getByRole('button', { name: 'Start', exact: true }).click();
    const bar = timed.locator('app-top-bar');
    for (const theme of THEMES) {
      await setTheme(timed, theme);
      await expect(timed.getByText('Connected', { exact: true })).toBeVisible();
      await expect(bar).toContainText('05:00');
      await timed.mouse.move(0, 0);
      await partShot(bar, `timer-${theme}`, counts(timed));
    }
    await timed.getByRole('button', { name: 'Stop the timer' }).click();
    await expect(timed.getByRole('button', { name: 'Stop the timer' })).toHaveCount(0);
  } finally {
    await timed.context().close();
  }
});

test('the agenda panel in German', async ({ browser }) => {
  const german = await login(browser, USER_A, {
    locale: 'de-DE',
    extraHTTPHeaders: { 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.5' },
  });
  try {
    await german.emulateMedia({ reducedMotion: 'reduce' });
    await german.goto(workshopUrl);
    await expect(german.getByText('Verbunden', { exact: true })).toBeVisible();
    await canvasSynced(german);
    await partShot(await openAgenda(german), 'agenda-panel-german');
  } finally {
    await german.context().close();
  }
});
