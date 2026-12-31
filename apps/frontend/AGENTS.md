# apps/frontend — Agent Instructions

The Angular shell. It embeds the React/Excalidraw canvas of `apps/frontend-canvas` as a custom element (`src/app/board/`).

See `docs/specs/frontend.md` and `docs/adr/0002-typescript-version-split.md`.

## Login

Every page needs a login (`src/app/auth/`, docs/specs/frontend.md "Login", ADR 0016): components use `SessionService`, never the login library directly, and tests use `provideFakeSession()` (`auth/testing.ts`) so no Keycloak is needed. Tokens are kept in memory by `TokenSafeStorage`; never move them to `localStorage` or `sessionStorage`, and keep `provideLogin()` the only place that registers the storage (it must come after `provideAuth`). The access token goes to `/api` only (`SECURE_ROUTES`). In the dev stack log in as the realm's dev user (README).

## Conventions

- A template finding that does not apply gets `<!-- eslint-disable-next-line <rule> -- <reason> -->` above the element.

## Verifying changes

Build with `pnpm --filter @elysion/frontend build`, not `exec ng build`: only its `prebuild` script builds the canvas element and copies it into `public/canvas/`. For anything touching routing or the shell, also run `ng serve` and check the page in a browser — type-checking doesn't catch broken UI.

## Localization (#738)

English is the source, German the second language. Mark every visible string (`i18n` / `i18n-<attribute>` with a custom id like `@@topbar.export.button`, or `$localize` in TypeScript); after a text change run `pnpm --filter @elysion/frontend i18n:extract` and add the German text to `src/locale/messages.de.xlf`. See `docs/specs/frontend.md`, "Localization".
