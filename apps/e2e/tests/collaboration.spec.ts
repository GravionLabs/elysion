import { type Page, expect, test } from '@playwright/test';
import {
  USER_A,
  USER_B,
  elementCount,
  emailOf,
  login,
  openBoard,
  pickTemplate,
} from './helpers.js';

/**
 * Two people on one board, in two browsers: what the shell and the realtime service do together. The tests of the
 * file run in order on one board (made from the Welcome to Elysion template by user A, shared with user B as an editor).
 * The canvas draws on a canvas element, so what is checked is what shows in the page: the top bar, the voting results.
 */
test.describe.configure({ mode: 'serial' });

const NOTE_TEXT = 'Pairing made the release smooth';
/**
 * The second note of the Welcome to Elysion template in a 1280x800 window, in the view a board opens with: all of it in view at no
 * more than 100 % (#954). Both people open the board that way (A reloads it after the template was applied), so the note is
 * at the same place for both.
 */
const FIRST_NOTE = { x: 510, y: 370 };

let a: Page;
let b: Page;
let boardUrl: string;

test.beforeAll(async ({ browser }) => {
  a = await login(browser, USER_A);
  b = await login(browser, USER_B);
});

test.afterAll(async () => {
  // Leave nothing behind on the stack: A deletes the board it made.
  if (a && boardUrl) {
    await a.goto('/');
    await a.getByText('E2E retrospective').first().hover();
    await a
      .getByRole('button', { name: /^Delete the board E2E retrospective/ })
      .click({ force: true });
    await a.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(a.getByText('E2E retrospective')).toHaveCount(0);
  }
  await a?.context().close();
  await b?.context().close();
});

test('a board made from a template can be shared with a second person', async () => {
  await a
    .getByRole('button', { name: /New board/ })
    .first()
    .click();
  await a.getByRole('textbox', { name: 'Board name' }).fill('E2E retrospective');
  await pickTemplate(a, 'Welcome to Elysion');
  await a.getByRole('button', { name: 'Create' }).click();
  await expect(a).toHaveURL(/\/board\/[0-9a-f-]+$/);
  boardUrl = a.url();
  await expect(a.getByText('Connected', { exact: true })).toBeVisible();
  // The template is applied by this browser.
  await expect.poll(() => elementCount(a)).toBeGreaterThan(0);
  const applied = await elementCount(a);
  // Opened again, the board shows all of the template at 100 %: the view B gets too (#954).
  await openBoard(a, boardUrl);
  await expect.poll(() => elementCount(a)).toBe(applied);

  await a.mouse.dblclick(FIRST_NOTE.x, FIRST_NOTE.y);
  await a.keyboard.type(NOTE_TEXT);
  await a.keyboard.press('Escape');
  await a.mouse.click(1255, 300);

  await a.getByRole('button', { name: /^Share/ }).click();
  await a.getByRole('combobox', { name: 'Person' }).fill(emailOf(USER_B));
  await a.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(a.getByText(emailOf(USER_B))).toBeVisible();
  await a.keyboard.press('Escape');

  await openBoard(b, boardUrl);
  // B is on the board for A: the people next to Share are listed by name ("dev2 is on this board" when B is the only
  // one, "On this board: dev1, dev2" with more).
  await expect(
    a.getByRole('list', {
      name: new RegExp(`^${USER_B} is on this board|^On this board: .*${USER_B}`),
    }),
  ).toBeVisible();
});

test('the other person has one avatar, and their cursor has its color', async () => {
  const people = a.getByRole('list', { name: `${USER_B} is on this board` });
  await expect(people.locator('.avatar')).toHaveCount(1);
  const color = await people
    .locator('.avatar')
    .evaluate((avatar) => getComputedStyle(avatar).backgroundColor);

  // Both boards show the same part, so B's pointer is drawn at the same place for A.
  const at = { x: 1000, y: 500 };
  await b.mouse.move(at.x - 20, at.y);
  await b.mouse.move(at.x, at.y);

  // The pixels inside the arrow of B's cursor on A's canvas, which is drawn above the board.
  const cursorPixels = () =>
    a.locator('.excalidraw canvas.interactive').evaluate(
      (canvas: HTMLCanvasElement, { point, wanted }) => {
        const box = canvas.getBoundingClientRect();
        const scale = canvas.width / box.width;
        const { data } = canvas
          .getContext('2d')!
          .getImageData(
            (point.x - box.x) * scale,
            (point.y - box.y) * scale,
            8 * scale,
            12 * scale,
          );
        let found = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (`rgb(${data[i]}, ${data[i + 1]}, ${data[i + 2]})` === wanted) found += 1;
        }
        return found;
      },
      { point: at, wanted: color },
    );
  await expect.poll(cursorPixels).toBeGreaterThan(10);
  // The cursor is there, so Excalidraw knows B; its own list of people would be there too.
  await expect(a.locator('.UserList__wrapper')).toBeHidden();
});

test('a timer started by one person counts down for the other', async () => {
  await a.getByRole('button', { name: /^Timer/ }).click();
  await a.getByRole('button', { name: 'Start', exact: true }).click();
  await a.mouse.click(1255, 300);

  const countdown = /0[0-5]:\d\d/;
  await expect(a.locator('app-top-bar')).toContainText(countdown);
  await expect(b.locator('app-top-bar')).toContainText(countdown);

  await a.getByRole('button', { name: 'Stop the timer' }).click();
  await expect(b.getByRole('button', { name: 'Stop the timer' })).toHaveCount(0);
});

test('a dot voting ends by itself when both people have voted, and shows the same result to both', async () => {
  await a.getByRole('button', { name: /^Voting/ }).click();
  await a.getByRole('button', { name: '3', exact: true }).click();
  // The preset is shown in the field before the number is typed over it (otherwise the typed digit is added to it).
  await expect(a.getByRole('textbox', { name: 'Votes per person' })).toHaveValue('3');
  await a.getByRole('textbox', { name: 'Votes per person' }).fill('1');
  await expect(a.getByRole('textbox', { name: 'Votes per person' })).toHaveValue('1');
  await a.getByRole('button', { name: 'Start', exact: true }).click();
  // Both canvases know the voting before a click can be a vote (otherwise the click only selects the note).
  await expect(a.getByRole('button', { name: /^Voting/ })).toContainText('1 left');
  await expect(b.getByRole('button', { name: /^Voting/ })).toContainText('1 left');

  await a.mouse.click(FIRST_NOTE.x, FIRST_NOTE.y);
  await b.mouse.click(FIRST_NOTE.x, FIRST_NOTE.y);

  for (const page of [a, b]) {
    const results = page.getByRole('dialog', { name: /^Results/ });
    await expect(results).toContainText(NOTE_TEXT);
    await expect(results).toContainText('2 votes in total');
  }
});

test('a viewer sees the board but cannot start a timer or a voting', async () => {
  await a.getByRole('button', { name: /^Share/ }).click();
  // The first select is the form's role, then one per member: A (the owner) and B.
  await a
    .getByRole('region', { name: 'Members' })
    .getByRole('combobox')
    .nth(1)
    .selectOption('Viewer');
  await a.keyboard.press('Escape');

  await b.reload();
  await expect(b.getByText('Connected', { exact: true })).toBeVisible();
  await expect(b.getByRole('button', { name: /^Timer/ })).toHaveCount(0);
  await expect(b.getByRole('button', { name: /^Start|^Voting/ })).toHaveCount(0);
  // The results of the voting that ended are still there to read.
  await expect(b.getByRole('button', { name: /^Results/ })).toBeVisible();
});

test('a viewer votes too, and a named voting shows who voted for what', async () => {
  // A starts another voting from the results of the last one, named, with one vote each.
  const results = (page: Page) => page.getByRole('dialog', { name: /^Results/ });
  if (!(await results(a).isVisible())) await a.getByRole('button', { name: /^Results/ }).click();
  await a.getByRole('button', { name: /New voting/ }).click();
  // The preset is shown in the field before the number is typed over it (otherwise the typed digit is added to it).
  await expect(a.getByRole('textbox', { name: 'Votes per person' })).toHaveValue(/^\d+$/);
  await a.getByRole('textbox', { name: 'Votes per person' }).fill('1');
  await expect(a.getByRole('textbox', { name: 'Votes per person' })).toHaveValue('1');
  await a.getByLabel(/Show who voted for what/).check();
  await a.getByRole('button', { name: 'Start', exact: true }).click();

  // B is a viewer: the top bar says so, and a click on the note is a vote all the same.
  await expect(b.locator('.viewer-chip')).toContainText('1 left');
  await b.mouse.click(FIRST_NOTE.x, FIRST_NOTE.y);
  await expect(b.locator('.viewer-chip')).toContainText('0 left');
  await a.mouse.click(FIRST_NOTE.x, FIRST_NOTE.y);

  for (const page of [a, b]) {
    // The clicks may land on one note ("Voted by dev1, dev2") or on two: what counts is the names.
    await expect(results(page)).toContainText('2 votes in total');
    for (const user of [USER_A, USER_B]) {
      await expect(results(page)).toContainText(new RegExp(`Voted by [\\w, ]*\\b${user}\\b`));
    }
  }
});
