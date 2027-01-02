import { AxeBuilder } from '@axe-core/playwright';
import { execFile } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  type Browser,
  type BrowserContextOptions,
  type Page,
  type Request,
  expect,
} from '@playwright/test';
import { BASE_URL, COMPOSE_ENV } from './stack.js';

export const USER_A = process.env.E2E_USER_A ?? 'dev1';
export const USER_B = process.env.E2E_USER_B ?? 'dev2';

/** The demo users' e-mail addresses follow their names (infra/keycloak/realm-elysion.json). */
export const emailOf = (user: string) => `${user}@elysion.local`;

/**
 * Fails the running test when the browser reports a Content-Security-Policy violation in the console (an enforced
 * policy says "Refused to ...", a report-only one "[Report Only] Refused to ..."). Armed for every page `login` makes.
 */
export function failOnCspViolation(page: Page): void {
  page.on('console', (message) => {
    const text = message.text();
    if (/Refused to|\[Report Only\]|Content Security Policy/i.test(text)) {
      expect.soft(text, 'a Content-Security-Policy violation').toBe('');
    }
  });
}

/**
 * Marks a canvas element once it has its board from the server (its `synced` event): the board's elements are in the scene and
 * the view it opens with is set. An init script, so that no event is missed.
 */
function markSyncedCanvases(): void {
  window.addEventListener(
    'synced',
    (event) => {
      if (event.target instanceof HTMLElement) event.target.dataset.e2eSynced = '';
    },
    true,
  );
}

/** Waits until the browser has painted what the page holds now. */
export async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

/** Waits until the board on the page has its content from the server and has drawn it (a page of `login`). */
export async function canvasSynced(page: Page): Promise<void> {
  await expect(page.locator('elysion-canvas[data-e2e-synced]')).toBeAttached();
  await nextFrames(page);
}

/**
 * Opens the app signed out and waits for Keycloak's login page. Docker changes the network interfaces of the host when a spec
 * starts a container again (`compose`), and Chromium then drops the requests under way with ERR_NETWORK_CHANGED, also those
 * of the spec that follows: an app without its script never gets to the login page. Only for that error the page is opened
 * again; anything else that keeps the login page away fails the test.
 */
async function openLoginPage(page: Page): Promise<void> {
  const networkChanged = (text?: string) => !!text?.includes('ERR_NETWORK_CHANGED');
  for (let left = 3; ; left -= 1) {
    let onFailed: (request: Request) => void = () => undefined;
    const dropped = new Promise<'dropped'>((resolve) => {
      onFailed = (request) => {
        if (networkChanged(request.failure()?.errorText)) resolve('dropped');
      };
      page.on('requestfailed', onFailed);
    });
    const opened = page
      .goto('/')
      .then(() => page.locator('#username').waitFor())
      .then(() => 'opened' as const)
      .catch((error: unknown) => {
        if (networkChanged(String(error))) return 'dropped' as const;
        throw error;
      });
    try {
      if ((await Promise.race([opened, dropped])) === 'opened') return;
    } finally {
      page.off('requestfailed', onFailed);
    }
    if (left === 1) throw new Error('The network of the host kept changing: no login page');
  }
}

/** Logs a demo user in through Keycloak (the password is the username) in a browser context of its own. */
export async function login(
  browser: Browser,
  user: string,
  options?: BrowserContextOptions,
): Promise<Page> {
  const context = await browser.newContext(options);
  await context.addInitScript(markSyncedCanvases);
  const page = await context.newPage();
  failOnCspViolation(page);
  await openLoginPage(page);
  await page.fill('#username', user);
  await page.fill('#password', user);
  await page.click('#kc-login');
  await expect(page.getByRole('button', { name: user, exact: true })).toBeVisible();
  return page;
}

/**
 * Moves the mouse from one point to another in steps, one animation frame each, as a hand does. Playwright's `steps` sends the
 * moves at once; headless WebKit then hands Excalidraw only some of them, and a drag ends short of where the mouse is (#968).
 */
export async function glide(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 8,
): Promise<void> {
  for (let step = 1; step <= steps; step++) {
    await page.mouse.move(
      from.x + ((to.x - from.x) * step) / steps,
      from.y + ((to.y - from.y) * step) / steps,
    );
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  }
}

/** Draws a rectangle of 60 by 40 px with the toolbar's tool, its corner at this point of the canvas. */
export async function drawRectangle(page: Page, x: number, y: number): Promise<void> {
  const box = (await page.locator('elysion-canvas').boundingBox())!;
  await page.getByTestId('elysion-tool-rectangle').click();
  await page.mouse.move(box.x + x, box.y + y);
  await page.mouse.down();
  await glide(page, { x: box.x + x, y: box.y + y }, { x: box.x + x + 60, y: box.y + y + 40 }, 5);
  await page.mouse.up();
}

/** The links of the rooms called `name` in the side bar (the link's name ends with the number of boards). */
export const roomLinks = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Rooms' }).getByRole('link', {
    name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\d+$`),
  });

/**
 * Deletes every room of the person called `name`: one left behind by an earlier run or another browser's project would make a
 * room link ambiguous. Each deletion is checked against a freshly loaded list.
 */
export async function deleteRoomsNamed(page: Page, name: string): Promise<void> {
  await openBoardList(page);
  for (let left = await roomLinks(page, name).count(); left > 0; left -= 1) {
    await roomLinks(page, name).first().click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    const deleted = page.waitForResponse(
      (r) => r.request().method() === 'DELETE' && /\/api\/rooms\/[^/]+$/.test(r.url()),
    );
    await page.getByRole('button', { name: 'Delete room' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete room' }).click();
    expect((await deleted).ok()).toBe(true);
    await openBoardList(page);
    await expect(roomLinks(page, name)).toHaveCount(left - 1);
  }
}

/**
 * The page for an `afterAll`: the same one, or a new page of its context (the same person) when the page crashed or was
 * closed, so that the clean-up still runs after a test that took the page down.
 */
export async function usablePage(page: Page): Promise<Page> {
  const alive = !page.isClosed() && (await page.evaluate(() => true).catch(() => false));
  return alive ? page : page.context().newPage();
}

/**
 * Logs a person in through the identity provider the realm brokers to (the stand-in realm `entra-stub`, ADR 0027): "Microsoft" on
 * Keycloak's page, then the form of the stand-in (the password is the username: `erika`, `emil`). The page has the name of the person.
 */
export async function loginThroughMicrosoft(
  browser: Browser,
  user: string,
  options?: BrowserContextOptions,
): Promise<Page> {
  const context = await browser.newContext(options);
  await context.addInitScript(markSyncedCanvases);
  const page = await context.newPage();
  failOnCspViolation(page);
  await openLoginPage(page);
  await page.locator('#social-microsoft').click();
  await page.fill('#username', user);
  await page.fill('#password', user);
  await page.click('#kc-login');
  await expect(page.getByRole('button', { name: user, exact: true })).toBeVisible();
  return page;
}

/**
 * Signs a demo user in once and closes the browser context again, so that Elysion knows them: a person is found in the
 * Share dialog or in administration only after their first sign-in (on a fresh stack nobody else has made it yet). A spec
 * that searches for a person calls it in its `beforeAll` (`sharing.spec.ts`, `audit.spec.ts`, `admin.spec.ts`), so that it
 * passes alone and not only after another spec signed them in.
 */
export async function knownPerson(browser: Browser, user: string): Promise<void> {
  const page = await login(browser, user);
  await page.context().close();
}

/** Opens a board and waits until the realtime connection is up and the board is there. */
export async function openBoard(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await canvasSynced(page);
}

/** Where the dots of the grid are: the same for two windows of one size that show the same part of the board. */
export const view = (page: Page) =>
  page.locator('.elysion-canvas').evaluate((root) => {
    const style = getComputedStyle(root);
    return ['--grid-spacing', '--grid-offset-x', '--grid-offset-y']
      .map((name) => style.getPropertyValue(name).trim())
      .join(' ');
  });

/**
 * Pans the canvas of a page the way a person does, with the wheel over the board, and waits until the view has moved. The dots
 * repeat every grid step (20 px at 100 %), so `deltaY` must not be a multiple of it: the view would read the same.
 */
export async function pan(page: Page, deltaY: number): Promise<void> {
  const before = await view(page);
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, deltaY);
  await expect.poll(() => view(page)).not.toBe(before);
}

/** The board list, with its first load done. */
export async function openBoardList(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('navigation', { name: 'Rooms' })).toBeVisible();
}

/** The New board dialog of the board list. */
export const newBoardDialog = (page: Page) =>
  page.getByRole('dialog', { name: 'New board', exact: true });

/**
 * Picks a template in the open New board dialog. The empty board list offers the same templates as cards (#952), so the
 * name alone is not unique on the page.
 */
export async function pickTemplate(page: Page, template: string): Promise<void> {
  await newBoardDialog(page).getByText(template, { exact: true }).click();
}

/** Makes a board from the board list (in the room whose view is open, if any) and waits until it is open; returns its URL. */
export async function createBoard(page: Page, name: string, template?: string): Promise<string> {
  await page
    .getByRole('button', { name: /New board/ })
    .first()
    .click();
  await page.getByRole('textbox', { name: 'Board name' }).fill(name);
  if (template) await pickTemplate(page, template);
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/board\/[0-9a-f-]+$/);
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  return page.url();
}

/**
 * The cards of the boards with this exact name in the list of the view (the grid of cards). The row "Recently opened" above
 * it (#952) shows the same names again, so the name alone is no board.
 */
export const boardCards = (page: Page, name: string) =>
  page.locator('ul.boards > li').filter({ has: page.getByText(name, { exact: true }) });

/** Deletes a board of the list by its name (the page shows the list that holds it); one of them if there are several. */
export async function deleteBoard(page: Page, name: string): Promise<void> {
  const cards = boardCards(page, name);
  const card = cards.first();
  // The list may still be loading: counting then would find none.
  await expect(card).toBeVisible();
  const before = await cards.count();
  await card.hover();
  await card
    .getByRole('button', { name: `Delete the board ${name}`, exact: true })
    .click({ force: true });
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(cards).toHaveCount(before - 1);
}

/** Deletes every board of the list with this name. */
export async function deleteBoardsNamed(page: Page, name: string): Promise<void> {
  while (await boardCards(page, name).count()) await deleteBoard(page, name);
}

/** The card of a board in the list of the view (not in "Recently opened"), by a part of its name. */
export const boardCard = (page: Page, name: string) =>
  page
    .locator('ul.boards')
    .getByRole('link', { name: new RegExp(name) })
    .first();

/** The elements on the board, read from the board's own Excalidraw export (what the canvas element offers). */
export interface BoardElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  locked?: boolean;
  backgroundColor: string;
  text?: string;
  fontSize?: number;
  containerId?: string | null;
  fileId?: string | null;
  points?: [number, number][];
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
}

/**
 * Right after a navigation to another board the canvas can be gone for a moment (or the page's context replaced under
 * the call). That is not an empty board: the read waits for the canvas (up to `timeout`) and fails if it never comes, so
 * that a check for 0 elements cannot pass on a page without a board. A canvas that is there but exports nothing (its
 * `exportBoard` gives `null` for a board without elements) is an empty board: no elements, no waiting.
 */
export async function boardElements(page: Page, timeout = 10_000): Promise<BoardElement[]> {
  const until = Date.now() + timeout;
  let problem = 'the board canvas is not on the page';
  for (;;) {
    const text = await page
      .evaluate(async () => {
        const canvas = document.querySelector<
          HTMLElement & { exportBoard?(format: string): Promise<Blob | null> }
        >('elysion-canvas');
        if (!canvas?.exportBoard) return null;
        const blob = await canvas.exportBoard('excalidraw');
        return blob ? await blob.text() : '{"elements":[]}'; // the canvas exports nothing for an empty board
      })
      .catch((error: unknown) => {
        problem = error instanceof Error ? error.message : String(error); // a navigation in between
        return null;
      });
    if (text !== null) return (JSON.parse(text) as { elements: BoardElement[] }).elements;
    if (Date.now() > until) throw new Error(`No board to read the elements of: ${problem}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export const elementCount = async (page: Page) => (await boardElements(page)).length;

/** Whether the tests may run `docker compose` against the stack (not where the stack is somebody else's: `E2E_NO_COMPOSE`). */
export const canUseCompose = !process.env.E2E_NO_COMPOSE;

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/**
 * Runs `docker compose <args>` in the repository root against this checkout's stack (its project name and ports, #890), with
 * extra environment variables for the call.
 */
export async function compose(args: string[], env: Record<string, string> = {}): Promise<void> {
  await promisify(execFile)('docker', ['compose', ...args], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...COMPOSE_ENV, ...env },
  });
}

/** Waits until the API answers (an anonymous request is refused with a 4xx) after a service was started again. */
export async function waitForApi(): Promise<void> {
  await expect
    .poll(
      async () => {
        try {
          return (await fetch(`${BASE_URL}/api/boards`)).status;
        } catch {
          return 0;
        }
      },
      { timeout: 60_000 },
    )
    .toBe(401);
}

/**
 * The places Excalidraw owns and Elysion does not control: its canvases (a drawing has no text alternative) and the hidden
 * inputs behind its tool buttons (they have no label of their own) and its menu triggers. The list is the allowlist of docs/specs/frontend.md, "Accessibility".
 */
export const AXE_ALLOWLIST = [
  '.excalidraw canvas',
  '.excalidraw input[aria-keyshortcuts]',
  // Radix' trigger elements in Excalidraw's menus point at content that is not rendered while the menu is closed.
  '.excalidraw [aria-controls^="radix-"]',
];

/** Fails when the page has a violation of the WCAG 2.1 A or AA rules outside the allowlist; `where` names the state in the message. */
export async function expectAccessible(page: Page, where: string): Promise<void> {
  if (page.context().browser()?.browserType().name() === 'firefox') {
    // axe reads ARIA element reflection (`ariaLabelledByElements` and the like) before the attributes; in Playwright's
    // Firefox a DOM update of the page after such a read crashes the content process (#968). Without the properties axe
    // reads the attributes, which give the same result. The app itself does not use them.
    await page.evaluate(() => {
      for (const name of Object.getOwnPropertyNames(Element.prototype)) {
        if (/^aria\w+Elements?$/.test(name)) {
          delete (Element.prototype as unknown as Record<string, unknown>)[name];
        }
      }
    });
  }
  // Contrast is measured on the colors the page ends with: a theme switch fades backgrounds (`--transition-fast`) while the
  // text color changes at once, and WebKit is slow enough for axe to see the first frame of it (#968).
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation instanceof CSSTransition)
          .map((animation) => animation.finished.catch(() => undefined)),
      ),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]),
  );
  // One `exclude` per entry: a list in one call would be read as a path through shadow roots.
  const builder = AXE_ALLOWLIST.reduce(
    (axe, selector) => axe.exclude(selector),
    new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']),
  );
  const results = await builder.analyze();
  const found = results.violations.map(
    (violation) =>
      `${violation.id} (${violation.impact}): ${violation.help}\n${violation.nodes
        .slice(0, 4)
        .map((node) => {
          const data = node.any[0]?.data as
            | { fgColor?: string; bgColor?: string; contrastRatio?: number }
            | undefined;
          const colors = data?.fgColor
            ? ` (${data.fgColor} on ${data.bgColor}, ${data.contrastRatio})`
            : '';
          return `    ${node.target.join(' ')}${colors}`;
        })
        .join('\n')}`,
  );
  expect.soft(found, `accessibility violations: ${where}`).toEqual([]);
}

/** Opens the board menu of the top bar (#951), where Import, Templates, Export and Library are; no-op when open. */
export async function openBoardMenu(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Board', exact: true });
  if ((await button.getAttribute('aria-expanded')) !== 'true') {
    await button.click();
  }
}

/** Chooses the theme in the account menu of the top bar or the page header (#1279) and closes the menu again. */
export async function chooseTheme(page: Page, theme: 'Light' | 'Dark' | 'System'): Promise<void> {
  const account = page.locator('app-user-menu .user-button');
  await account.click();
  await page
    .getByRole('group', { name: 'Theme' })
    .getByRole('menuitemradio', { name: theme, exact: true })
    .click();
  await account.click();
  await expect(page.getByRole('menu', { name: 'Account' })).toHaveCount(0);
}

export interface Sent {
  name: string;
  type: string;
  base64: string;
}

export const sentFile = (name: string, type: string, bytes: Buffer | string): Sent => ({
  name,
  type,
  base64: Buffer.from(bytes).toString('base64'),
});

/** Sends a `drop` (at a point of the page) or a `paste` carrying the files, as a browser does. */
export async function sendFiles(
  page: Page,
  kind: 'drop' | 'paste',
  files: Sent[],
  at = { x: 640, y: 400 },
) {
  await page.evaluate(
    ({ kind: eventKind, files: sent, at: point }) => {
      const transfer = new DataTransfer();
      for (const item of sent) {
        const bytes = Uint8Array.from(atob(item.base64), (c) => c.charCodeAt(0));
        transfer.items.add(new File([bytes], item.name, { type: item.type }));
      }
      if (eventKind === 'drop') {
        const target = document.elementFromPoint(point.x, point.y) ?? document.body;
        target.dispatchEvent(
          new DragEvent('drop', {
            dataTransfer: transfer,
            clientX: point.x,
            clientY: point.y,
            bubbles: true,
            cancelable: true,
          }),
        );
      } else {
        const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
        // Firefox's constructor copies only the strings of `clipboardData`, not the files (#968): the event gets the
        // transfer itself, as a real paste has it in every browser.
        Object.defineProperty(paste, 'clipboardData', { value: transfer });
        (document.activeElement ?? document.body).dispatchEvent(paste);
      }
    },
    { kind, files, at },
  );
}
