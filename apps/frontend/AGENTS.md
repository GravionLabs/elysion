# apps/frontend

- Components use `SessionService`, never the login library directly.
- Tokens stay in memory (`TokenSafeStorage`): never put one into `localStorage` or `sessionStorage`. The access token goes to `/api` only (`SECURE_ROUTES`).
- Mark every visible string (`i18n` or `i18n-<attribute>` with an id like `@@topbar.export.button`, or `$localize`). After a change of a text run `pnpm --filter @elysion/frontend i18n:extract` and add the German text to `src/locale/messages.de.xlf`.
- `src/demo/` is the demo of the whole app in the browser ([ADR 0041](../../docs/adr/0041-a-demo-of-the-whole-app-in-the-browser.md)): nothing in `src/app/` imports from it, and its texts are in `src/demo/strings.ts`, not `i18n`. A new `/api` call needs a route in `src/demo/backend/`; a changed rule may need the same change there.
- Browser tests: `apps/e2e/demo/` checks the built demo without a stack (`pnpm --filter @elysion/e2e test:demo`, after `build:demo`), `apps/e2e/tests/` what needs the services (`apps/e2e/AGENTS.md`).
- Check: build with `pnpm --filter @elysion/frontend build`, not `ng build`: only its `prebuild` builds the canvas element. For a change of routing or the shell, also run `ng serve` and look at the page in a browser.
