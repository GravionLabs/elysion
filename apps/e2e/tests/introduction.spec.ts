import { type Locator, type Page, expect, test } from '@playwright/test';
import {
  canvasSynced,
  createBoard,
  deleteBoardsNamed,
  elementCount,
  expectAccessible,
  glide,
  login,
  openBoardList,
  pan,
  usablePage,
} from './helpers.js';
import { KEYCLOAK_URL } from './stack.js';

/**
 * The introduction on the sample board (#1311): a person who signs in for the first time goes through the steps with the
 * mouse on the real canvas and top bar, with a reload in the middle. The person is made in Keycloak with the service account of the dev
 * realm's `elysion-bff` and removed again; their Elysion user stays, without any board. The tests run in order on one board.
 */
test.describe.configure({ mode: 'serial' });

const PERSON = `e2e-introduction-${Date.now()}`;
const BOARD = 'Welcome to Elysion';
const OWN_BOARD = `${PERSON} own`;
const ADMIN = `${KEYCLOAK_URL}/admin/realms/elysion/users`;

let a: Page;

async function adminHeaders(): Promise<Record<string, string>> {
  const answer = await fetch(`${KEYCLOAK_URL}/realms/elysion/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: 'elysion-bff',
      client_secret: 'elysion-bff-dev-secret',
    }),
  });
  const { access_token: token } = (await answer.json()) as { access_token: string };
  return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
}

const card = (page: Page) => page.getByRole('region', { name: 'Introduction' });
const ring = (page: Page) => page.locator('app-introduction-card .spot');

/** The ring lies around this control of the toolbar, and a click in its middle still meets the control. */
async function expectRingAround(page: Page, testId: string): Promise<void> {
  await expectRingOver(page, page.getByTestId(testId));
}

async function expectRingOver(page: Page, target: Locator): Promise<void> {
  const control = (await target.boundingBox())!;
  await expect
    .poll(async () => {
      const box = await ring(page).boundingBox();
      return (
        box !== null && box.x <= control.x + 1 && box.x + box.width >= control.x + control.width - 1
      );
    })
    .toBe(true);
  await target.click({ trial: true });
}

/** The card lies inside the window and on neither the top bar nor the toolbar. */
async function expectCardClear(page: Page): Promise<void> {
  const box = (await card(page).boundingBox())!;
  const bar = (await page.locator('app-top-bar').boundingBox())!;
  const tools = (await page.locator('.elysion-toolbar').boundingBox())!;
  const window = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(window.width);
  expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(box.y + box.height).toBeLessThanOrEqual(tools.y);
  for (const button of await card(page).getByRole('button').all()) {
    const { y, height } = (await button.boundingBox())!;
    expect(y).toBeGreaterThanOrEqual(box.y);
    expect(y + height).toBeLessThanOrEqual(box.y + box.height);
  }
}

/** The same in a phone's window; the window is put back. */
async function expectCardClearOnPhone(page: Page): Promise<void> {
  const before = page.viewportSize()!;
  for (const size of [
    { width: 360, height: 640 },
    { width: 640, height: 360 },
  ]) {
    await page.setViewportSize(size);
    await expect(async () => expectCardClear(page)).toPass({ timeout: 5000 });
  }
  await page.setViewportSize(before);
}

/** Neither the properties panel nor the open results cover the card, and its buttons can be reached (#1342). */
async function expectCardUncovered(page: Page): Promise<void> {
  const panel = page.locator('.elysion-canvas .App-menu__left');
  await expect(panel).toBeVisible();
  await expect(async () => {
    const box = (await card(page).boundingBox())!;
    for (const over of [panel, page.getByRole('dialog', { name: /^Results/ })]) {
      const other = await over.boundingBox({ timeout: 100 }).catch(() => null);
      if (other === null) continue;
      const apart =
        box.x + box.width <= other.x ||
        other.x + other.width <= box.x ||
        box.y + box.height <= other.y ||
        other.y + other.height <= box.y;
      expect(apart).toBe(true);
    }
  }).toPass({ timeout: 5000 });
  for (const button of await card(page).getByRole('button').all())
    await button.click({ trial: true });
}

/** A new note lies in the middle of the board. */
const middle = async (page: Page) => {
  const box = (await page.locator('elysion-canvas').boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, top: box.y };
};

async function dragNoteAside(page: Page): Promise<void> {
  const { x, y } = await middle(page);
  await page.mouse.move(x - 30, y - 30);
  await page.mouse.down();
  await glide(page, { x: x - 30, y: y - 30 }, { x: x - 290, y: y - 30 });
  await page.mouse.up();
}

test.beforeAll(async ({ browser }) => {
  const created = await fetch(ADMIN, {
    method: 'POST',
    headers: await adminHeaders(),
    body: JSON.stringify({
      username: PERSON,
      email: `${PERSON}@example.com`,
      emailVerified: true,
      enabled: true,
      firstName: 'Nora',
      lastName: 'Neu',
      credentials: [{ type: 'password', value: PERSON, temporary: false }],
    }),
  });
  expect(created.status).toBe(201);
  a = await login(browser, PERSON);
});

test.afterAll(async () => {
  if (a) {
    const page = await usablePage(a);
    await openBoardList(page);
    await deleteBoardsNamed(page, BOARD);
    await deleteBoardsNamed(page, OWN_BOARD);
    await page.context().close();
  }
  const headers = await adminHeaders();
  const found = (await (
    await fetch(`${ADMIN}?username=${PERSON}&exact=true`, { headers })
  ).json()) as { id: string }[];
  for (const { id } of found) await fetch(`${ADMIN}/${id}`, { method: 'DELETE', headers });
});

test('the sample board offers the introduction, which waits for the person', async () => {
  await a.getByRole('link', { name: 'Open it' }).click();
  await canvasSynced(a);
  await expect.poll(() => elementCount(a)).toBeGreaterThan(10); // its template was written
  await expect(card(a).getByRole('button', { name: 'Not now' })).toBeVisible();
  await expect(card(a)).not.toContainText('of 7');
  await expectAccessible(a, 'the offer of the introduction');
  await expectCardClearOnPhone(a);

  await card(a).getByRole('button', { name: 'Start the introduction' }).press('Space');
  await expect(card(a)).toContainText('Step 1 of 7');
  await expectRingAround(a, 'elysion-tool-sticky');
  await expectAccessible(a, 'a step of the introduction');
  await expectCardClearOnPhone(a);
});

test('a note, its text and its place are the first steps', async () => {
  await a.getByTestId('elysion-tool-sticky').click();
  await expect(card(a)).toContainText('Done: Add a sticky note');
  await expect(card(a)).toContainText('Step 2 of 7');
  await expect(ring(a)).toHaveCount(0);

  const { x, y, top } = await middle(a);
  await a.mouse.dblclick(x, y);
  await a.keyboard.type('Mine');
  await a.mouse.click(x, top + 30);
  await expect(card(a)).toContainText('Step 3 of 7');
  await expectRingAround(a, 'elysion-zoom-in');

  await dragNoteAside(a);
  await expect(card(a).getByRole('listitem').filter({ hasText: 'Note moved' })).toContainText(
    '(done)',
  );
});

test('after a reload it goes on where it was', async () => {
  await a.reload();
  await canvasSynced(a);
  await expect(card(a)).toContainText('Step 3 of 7');
  await expect(card(a).getByRole('listitem').filter({ hasText: 'Note moved' })).toContainText(
    '(done)',
  );

  await pan(a, 130);
  await expect(card(a)).toContainText('Step 4 of 7');
  await expectCardClearOnPhone(a);
});

test('two notes are connected', async () => {
  await expect(ring(a)).toHaveCount(0); // nothing to connect is selected
  await a.keyboard.press('n');
  await dragNoteAside(a);
  await a.keyboard.press('n');
  const { x, y } = await middle(a);
  await a.mouse.click(x - 290, y - 30);
  await a.keyboard.down('Shift');
  await a.mouse.click(x - 30, y - 30);
  await a.keyboard.up('Shift');
  await expectRingAround(a, 'elysion-connect');
  await a.getByRole('button', { name: 'More options' }).click(); // the panel instead of the notes' bar
  await expectCardUncovered(a);
  await a.getByTestId('elysion-connect').click();

  await expect(card(a)).toContainText('Done: Connect two notes');
  await expect(card(a)).toContainText('Step 5 of 7');
});

const timerControl = (page: Page) => page.locator('app-top-bar [data-control="timer"]');

test('a timer is started and stopped, with the ring on the top bar also in a narrow window', async () => {
  await expectRingOver(a, timerControl(a).getByRole('button', { name: 'Timer' }));
  const before = a.viewportSize()!;
  for (const width of [900, 390]) {
    await a.setViewportSize({ width, height: 700 });
    await expectRingOver(a, timerControl(a).getByRole('button', { name: 'Timer' }));
  }
  await a.setViewportSize(before);

  await timerControl(a).getByRole('button', { name: 'Timer' }).click();
  await timerControl(a).getByRole('button', { name: 'Start', exact: true }).click();
  await expect(card(a)).toContainText('Done: Start a timer');
  await expectAccessible(a, 'the timer step of the introduction');
  await expectCardClearOnPhone(a);

  await card(a).getByRole('button', { name: 'Stop the timer' }).click();
  await expect(a.getByRole('timer')).toHaveCount(0);
  await card(a).getByRole('button', { name: 'Next' }).click();
});

test('a voting on two notes is started, voted in and ended, with the lock and the frames', async () => {
  const votingControl = a.locator('app-top-bar [data-control="voting"]');
  const nextPart = card(a).locator('[aria-current="step"]');
  const frames = a.locator('[data-voting-frame]');
  await expect(card(a)).toContainText('Step 6 of 7');
  const { x, y } = await middle(a);
  await a.mouse.click(x, y + 170); // beside everything
  await expect(nextPart).toContainText('Select notes');
  await expect(ring(a)).toHaveCount(0);

  await a.mouse.click(x - 290, y - 30);
  await a.keyboard.down('Shift');
  await a.mouse.click(x - 30, y - 30);
  await a.keyboard.up('Shift');
  await expect(nextPart).toContainText('Start the voting');
  await expectRingOver(a, votingControl.getByRole('button', { name: 'Voting' }));
  await votingControl.getByRole('button', { name: 'Voting' }).click();
  await votingControl.getByRole('button', { name: 'Start', exact: true }).click();

  await expect(nextPart).toContainText('Click one of the framed notes');
  await expect(frames).toHaveCount(2);
  await expect(a.getByTestId('elysion-tool-sticky')).toBeDisabled(); // the board is locked
  await expectAccessible(a, 'the voting step of the introduction');
  const frame = (await frames.first().boundingBox())!;
  await a.mouse.click(frame.x + frame.width / 2, frame.y + frame.height / 2);
  await expect(nextPart).toContainText('End the voting');
  await expectCardClearOnPhone(a);

  await card(a).getByRole('button', { name: 'Skip' }).click();
  await expect(card(a)).toContainText('End the voting?');
  await card(a).getByRole('button', { name: 'Back' }).click();
  await votingControl.getByRole('button', { name: /^Voting/ }).click();
  await votingControl.getByRole('button', { name: 'End voting' }).click();

  await expect(card(a)).toContainText('Done: Try a voting');
  await expect(frames).toHaveCount(0);
  await expect(a.getByTestId('elysion-tool-sticky')).toBeEnabled();
  const dialog = a.getByRole('dialog', { name: /^Results/ });
  await expect(async () => {
    const results = (await dialog.boundingBox())!;
    const box = (await card(a).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(results.x);
  }).toPass({ timeout: 5000 });
  // No room side by side: the dialog lies on top.
  const before = a.viewportSize()!;
  await a.setViewportSize({ width: 390, height: 700 });
  for (const name of ['Close the results', 'Clear results'])
    await dialog.getByRole('button', { name }).click({ trial: true });
  await a.setViewportSize(before);

  // A selected note on a board with results, with the dialog open and closed.
  await a.mouse.click(x - 290, y - 30);
  await a.getByRole('button', { name: 'More options' }).click();
  await expectCardUncovered(a);
  await dialog.getByRole('button', { name: 'Close the results' }).click();
  await expectCardUncovered(a);
  await card(a).getByRole('button', { name: 'Next' }).click();
});

test('Share is shown, and the introduction ends with an own board, once', async () => {
  await expect(card(a)).toContainText('Step 7 of 7');
  const share = a.locator('app-top-bar [data-control="share"]');
  await expectRingOver(a, share);
  const before = a.viewportSize()!;
  await a.setViewportSize({ width: 390, height: 700 }); // the button shows only its icon, on the first of two rows
  await expectRingOver(a, share);
  await a.setViewportSize(before);
  await card(a).getByRole('button', { name: 'Next' }).click();

  await expect(card(a)).toContainText('You have finished the introduction');
  await expectCardClearOnPhone(a);
  await card(a).getByRole('button', { name: 'New board' }).click();
  await expect(a.getByRole('dialog', { name: 'New board' })).toBeVisible();
  await a.keyboard.press('Escape');

  await a.getByRole('link', { name: BOARD }).first().click();
  await canvasSynced(a);
  await expect(a.getByTestId('elysion-tool-sticky')).toBeVisible();
  await expect(card(a)).toHaveCount(0);
});

test('it starts again from the canvas menu on an own board', async () => {
  await openBoardList(a);
  await createBoard(a, OWN_BOARD);
  await canvasSynced(a);
  await expect(card(a)).toHaveCount(0);

  await a.getByTestId('elysion-menu').click();
  await a.getByRole('menuitem', { name: 'Start the introduction' }).click();
  await expect(card(a)).toContainText('Step 1 of 7');

  await a.getByTestId('elysion-tool-sticky').click();
  await expect(card(a)).toContainText('Step 2 of 7');
  await a.getByTestId('elysion-menu').click();
  await a.getByRole('menuitem', { name: 'Start the introduction' }).click();
  await expect(card(a)).toContainText('Step 1 of 7');
});
