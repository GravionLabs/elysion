# apps/e2e

Two sets of browser tests:

- `tests/` needs the whole stack: `pnpm demo`, then `pnpm test:browser`. For what only the services can show: login, rights, two people, the services' rules.
- `demo/` runs the built demo without a container: `pnpm --filter @elysion/frontend build:demo`, then `pnpm --filter @elysion/e2e test:demo`. For the main flows of the app in the demo (ADR 0041). A test takes `test` from `demo/fixtures.ts`, imports nothing that reads `tests/stack.ts`, and a new page or dialog of the app goes into `demo/pages.spec.ts`.
- A new `/api` call of the app needs a route in the demo backend (`apps/frontend/src/demo/backend/`), else these tests fail.

Rules for `tests/`:

- Keep a test independent of the data of other tests and leave nothing behind on the stack.
- Before a check that something did not happen, wait for something that comes after it would have.
- A spec that searches for a person signs them in first with `knownPerson(browser, user)` (`helpers.ts`): the stack knows a person only after their first sign-in. Do not rely on an earlier spec having done it.
- Never branch on `count()` of a list that loads after the page shows: `count()` does not wait. Wait for the list or a response first.
