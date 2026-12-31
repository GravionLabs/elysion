# apps/frontend

- Components use `SessionService`, never the login library directly.
- Tokens stay in memory (`TokenSafeStorage`): never put one into `localStorage` or `sessionStorage`. The access token goes to `/api` only (`SECURE_ROUTES`).
- Mark every visible string (`i18n` or `i18n-<attribute>` with an id like `@@topbar.export.button`, or `$localize`). After a change of a text run `pnpm --filter @elysion/frontend i18n:extract` and add the German text to `src/locale/messages.de.xlf`.
- Check: build with `pnpm --filter @elysion/frontend build`, not `ng build`: only its `prebuild` builds the canvas element. For a change of routing or the shell, also run `ng serve` and look at the page in a browser.
