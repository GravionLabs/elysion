# apps/e2e — browser tests of the running stack

Playwright tests with two browsers on one board (user A and user B). They are **not** part of `pnpm test`: they need the whole stack.

## Commands

```sh
pnpm demo                                   # or: docker compose up -d --build (the stack, on http://localhost)
pnpm --filter @elysion/e2e exec playwright install chromium firefox webkit   # once
pnpm test:browser                           # Chromium all specs, Firefox and WebKit the listed ones; --project=firefox for one
E2E_ALL_BROWSERS=true pnpm test:browser     # all specs in all three, as before a release
bash scripts/side-by-side.sh <version> --tab  # update/: a tab of a release while the services become the checkout's (deletes the stack's data with --force)
```

- `E2E_USER_A` / `E2E_USER_B` (default `dev1` and `dev2`; the password is the username).
- `E2E_BASE_URL` and `E2E_KEYCLOAK_URL` (default: the stack of this checkout, `http://localhost` and `http://localhost:8081` unless `ELYSION_STACK` and `ELYSION_PORT_OFFSET` in the environment or the root `.env` name a second stack, #890, `tests/stack.ts`), `E2E_CHROME_PATH` (a browser of the machine instead of Playwright's own, Chromium only).
- CI runs them in `container.yml` after `scripts/demo-smoke.sh`: on the release pull request and for a change of the stack all specs in Chromium and the listed ones in Firefox and WebKit, only the changed specs in Chromium for a pull request that changes `apps/e2e`, none for a change of an app's source (#1167). After the merge into `main`, all specs run in all three, and a red run publishes nothing (#1185). A failure uploads the Playwright report as an artifact. In CI the run stops after 5 failed tests (`maxFailures: 5` in `playwright.config.ts`; unlimited locally), a failed test is retried once and the timeout is 90 s. A test that passes only on the retry is listed as flaky and fails the run (`failOnFlakyTests`, #1108).

## Writing tests

- A new spec runs in Chromium only. When to enter it in `CROSS_BROWSER_SPECS` of `playwright.config.ts`: [e2e-browsers.md](../../docs/agents-md-refs/e2e-browsers.md).
- The tests of a file run in order on one board that the first test makes and the last one deletes. The canvas is drawn on a `<canvas>`:
  check what shows in the page (the top bar, the results dialog), and click the notes by the coordinates of the Retrospective template in a
  1280x800 window (`FIRST_NOTE`).
- Keep a test independent of the data of other tests and leave nothing behind on the stack.
- **No fixed sleeps:** wait for a condition. `canvasSynced` (part of `openBoard`) waits for the board's content, `pan` for the view to move. Before a check that something did **not** happen, wait for something that comes after it would have (a later change that arrives, a second export). `pnpm lint` refuses `waitForTimeout`; where time itself is under test (a token running out), disable `no-restricted-properties` for that line and say why.
- **The canvas helpers** (`helpers.ts`): `boardElements(page)` / `elementCount(page)` read the board's own Excalidraw export (what the canvas element offers, `exportBoard('excalidraw')`), so a test checks elements, their ids, positions and bindings, not pixels. Draw with the mouse in page coordinates and keep clear of the property panel (the left 220 px while a tool is active) and of the toolbar at the bottom. `createBoard`, `deleteBoardsNamed`, `openBoardList` and `boardCard` do the board list.
- **A person is known only after their first sign-in (#1018).** On a fresh stack the business backend has no person for a demo user until they signed in once, so a search for them (the Share dialog's "Person", the administration's people) finds nothing. A spec that searches for a person signs them in first: `knownPerson(browser, user)` in `helpers.ts` (`sharing.spec.ts`, `audit.spec.ts`, `admin.spec.ts`). Do not rely on an earlier spec having done it.
- **A Content-Security-Policy violation fails the test:** `login` arms `failOnCspViolation` on its page (a console message "Refused to …" or "[Report Only] …" is a soft failure of the running test). The stack's policy is enforced, so a new external font, image or script of the app shows up here first.
- **Never branch on `count()` of a list that loads after the page shows** (#1017): `openBoardList` waits for the `Rooms` navigation, which shows before `GET /api/rooms` has answered, and `locator.count()` does not wait, so `if (await roomLink(a).count())` can see an empty list and skip a clean-up. Wait for the list (or a response) first, or delete by name against a reloaded list as #1014 does.

## Read before

- Before adding a spec, or looking for the spec that covers a feature, read [e2e-suites.md](../../docs/agents-md-refs/e2e-suites.md).
- Before running or changing a spec that signs in as anyone but `dev1`/`dev2`, or that needs a realm client or stops a container (`sso`, `admin`, `access-tokens`, `sign-up`, `deactivation`, `reconnect`, `save-failing`), or when one of them fails on your stack, read [e2e-stack-requirements.md](../../docs/agents-md-refs/e2e-stack-requirements.md).
- Before writing or changing a test (mouse drags, clipboard, pixels, accessibility checks) or fixing a failure that shows in one browser only, read [e2e-browsers.md](../../docs/agents-md-refs/e2e-browsers.md).
