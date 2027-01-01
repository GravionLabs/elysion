import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  USER_B,
  createBoard,
  deleteBoardsNamed,
  emailOf,
  knownPerson,
  login,
  nextFrames,
  openBoard,
  openBoardList,
  usablePage,
} from './helpers.js';

/**
 * The top bar of a board in a narrow window (#1274): with a long name and two other people on the board the title stays
 * readable, nothing overlaps or leaves the window, and every control keeps its name. Only a browser with a layout shows it.
 */
test.describe.configure({ mode: 'serial' });

const NAME = 'E2E sprint retrospective of the platform team 2027'; // 50 characters
const THIRD = 'dev';
const WIDTHS = [1280, 1024, 768, 390];
const HEIGHT = 800;
const GERMAN = {
  locale: 'de-DE',
  extraHTTPHeaders: { 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.5' },
};

const LANGUAGES = [
  {
    language: 'English',
    options: {},
    connected: 'Connected',
    notConnected: /^(Connecting…|Offline)$/,
    links: ['Elysion: all boards', 'All boards'],
    buttons: [
      `Rename the board ${NAME}`,
      'Favorite',
      'Timer',
      'Voting',
      'Agenda',
      'Present',
      'Share',
      'Board',
      USER_A,
      `Follow ${USER_B}`,
      `Follow ${THIRD}`,
    ],
  },
  {
    language: 'German',
    options: GERMAN,
    connected: 'Verbunden',
    notConnected: /^(Verbinden…|Offline)$/,
    links: ['Elysion: alle Boards', 'Alle Boards'],
    buttons: [
      `Das Board ${NAME} umbenennen`,
      'Favorit',
      'Timer',
      'Abstimmung',
      'Agenda',
      'Präsentieren',
      'Teilen',
      'Board',
      USER_A,
      `${USER_B} folgen`,
      `${THIRD} folgen`,
    ],
  },
];

let owner: Page;
let others: Page[] = [];
let url: string;

/** What is wrong with the layout of the bar: controls that lie on each other or leave the window, a page that scrolls sideways. */
const layoutFaults = (page: Page) =>
  page.evaluate(() => {
    const faults: string[] = [];
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > width) {
      faults.push(`the page is ${document.documentElement.scrollWidth - width} px too wide`);
    }
    const boxes = [
      ...document.querySelectorAll<HTMLElement>(
        'app-top-bar a, app-top-bar button, app-top-bar h1, app-top-bar .status, app-top-bar .chip',
      ),
    ]
      // The title's button is the title itself.
      .filter((control) => !control.matches('.title-button') && control.checkVisibility())
      .map((control) => ({
        control,
        name: `${control.tagName}.${control.className} "${control.textContent?.trim()}"`,
        box: control.getBoundingClientRect(),
      }));
    for (const [index, a] of boxes.entries()) {
      if (a.box.left < 0 || a.box.right > width) faults.push(`${a.name} leaves the window`);
      for (const b of boxes.slice(index + 1)) {
        // The avatars are a stack by design.
        if (a.control.matches('.avatar') && b.control.matches('.avatar')) continue;
        const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (x > 0.5 && y > 0.5) faults.push(`${a.name} overlaps ${b.name}`);
      }
    }
    return faults;
  });

const widthOf = async (page: Page, selector: string) =>
  (await page.locator(selector).boundingBox())?.width ?? 0;

async function resize(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: HEIGHT });
  await nextFrames(page);
}

/** The panel that is open lies inside the window. */
async function expectInside(page: Page, selector: string): Promise<void> {
  const panel = page.locator(selector);
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(box.x, `${selector} starts in the window`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${selector} ends in the window`).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
}

test.beforeAll(async ({ browser }) => {
  await knownPerson(browser, USER_B);
  await knownPerson(browser, THIRD);
  owner = await login(browser, USER_A);
  await openBoardList(owner);
  await deleteBoardsNamed(owner, NAME);
  url = await createBoard(owner, NAME);

  await owner.getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = owner.getByRole('dialog', { name: /^Share/ });
  for (const user of [USER_B, THIRD]) {
    await dialog.getByRole('combobox', { name: 'Person' }).fill(emailOf(user));
    await dialog.getByRole('button', { name: 'Add', exact: true }).first().click();
    await expect(dialog.getByText(emailOf(user))).toBeVisible();
  }

  others = [await login(browser, USER_B), await login(browser, THIRD)];
  for (const other of others) await openBoard(other, url);
});

test.afterAll(async () => {
  for (const other of others) await other.context().close();
  if (owner) {
    owner = await usablePage(owner);
    await openBoardList(owner);
    await deleteBoardsNamed(owner, NAME);
  }
  await owner?.context().close();
});

for (const { language, options, connected, notConnected, links, buttons } of LANGUAGES) {
  test(`the title is readable and every control has its place and name, ${language}`, async ({
    browser,
  }) => {
    const page = await login(browser, USER_A, options);
    try {
      await page.goto(url);
      await expect(page.getByRole('status').filter({ hasText: connected })).toBeVisible();
      await expect(page.locator('app-top-bar .presence button')).toHaveCount(2);
      const bar = page.locator('app-top-bar');

      for (const width of [...WIDTHS, 767, 600]) {
        await resize(page, width);
        const at = `at ${width} px`;
        expect(await layoutFaults(page), at).toEqual([]);
        if (WIDTHS.includes(width)) {
          expect(await widthOf(page, 'app-top-bar h1'), `the title ${at}`).toBeGreaterThanOrEqual(
            120,
          );
        }
        for (const name of links) {
          await expect(bar.getByRole('link', { name, exact: true }), at).toHaveCount(1);
        }
        for (const name of buttons) {
          await expect(bar.getByRole('button', { name, exact: true }), at).toHaveCount(1);
        }
        await expect(bar.getByRole('status'), at).toHaveText(connected);
        expect(await widthOf(page, 'app-top-bar .status-dot'), at).toBeGreaterThan(0);

        // The canvas has the rest of the window, whether the bar has one row or two.
        const header = (await page.locator('app-top-bar header').boundingBox())!;
        const canvas = (await page.locator('elysion-canvas').boundingBox())!;
        expect(canvas.y, at).toBeCloseTo(header.y + header.height, 0);
        expect(canvas.y + canvas.height, at).toBeCloseTo(HEIGHT, 0);
      }
    } finally {
      await page.context().close();
    }
  });

  test(`a state other than "Connected" is written out from 600 px up, ${language}`, async ({
    browser,
  }) => {
    const page = await login(browser, USER_A, options);
    try {
      // The realtime connection never opens.
      await page.routeWebSocket(/.*/, (socket) => void socket.close());
      await page.goto(url);
      const status = page.locator('app-top-bar .status');
      await expect(status).toHaveText(notConnected);
      for (const width of [...WIDTHS, 767, 600]) {
        await resize(page, width);
        const text = await widthOf(page, 'app-top-bar .status-label');
        if (width >= 600) expect(text, `at ${width} px`).toBeGreaterThan(20);
        else expect(text, `at ${width} px`).toBeLessThanOrEqual(1);
        await expect(status).toHaveText(notConnected);
        expect(await layoutFaults(page), `at ${width} px`).toEqual([]);
      }
    } finally {
      await page.context().close();
    }
  });
}

test('the menus and panels of the bar stay inside a window of 390 px', async () => {
  await openBoard(owner, url);
  await resize(owner, 390);
  const bar = owner.locator('app-top-bar');
  const press = (name: string) => bar.getByRole('button', { name, exact: true }).click();

  await press('Voting');
  await expectInside(owner, 'app-voting-menu .menu');
  await press('Voting');
  await press('Present');
  await expectInside(owner, 'app-present-menu .menu');
  await press('Present');
  await press(USER_A);
  await expectInside(owner, 'app-user-menu .menu');
  await press(USER_A);

  await press('Board');
  await expectInside(owner, 'app-board-menu .panel');
  await press('Templates');
  await expectInside(owner, 'app-template-menu .menu');
  await press('Templates');
  await press('Export');
  await expectInside(owner, 'app-export-menu .popup');
  await press('Export');
  await press('Board');

  await press('Timer');
  await expectInside(owner, 'app-timer-menu .menu');
  await owner.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(bar.getByRole('timer')).toBeVisible();
  try {
    // With the countdown in the bar the menus' buttons stand further right.
    expect(await layoutFaults(owner)).toEqual([]);
    await press('Voting');
    await expectInside(owner, 'app-voting-menu .menu');
    await press('Voting');
    for (const width of WIDTHS) {
      await resize(owner, width);
      expect(await layoutFaults(owner), `with a timer at ${width} px`).toEqual([]);
      expect(
        await widthOf(owner, 'app-top-bar h1'),
        `the title with a timer at ${width} px`,
      ).toBeGreaterThanOrEqual(120);
    }
  } finally {
    await owner.getByRole('button', { name: 'Stop the timer' }).click();
  }
});
