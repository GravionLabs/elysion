# apps/e2e

- The tests need the whole stack: `pnpm demo`, then `pnpm test:browser`.
- Keep a test independent of the data of other tests and leave nothing behind on the stack.
- Before a check that something did not happen, wait for something that comes after it would have.
- A spec that searches for a person signs them in first with `knownPerson(browser, user)` (`helpers.ts`): the stack knows a person only after their first sign-in. Do not rely on an earlier spec having done it.
- Never branch on `count()` of a list that loads after the page shows: `count()` does not wait. Wait for the list or a response first.
