# apps/frontend — Agent Instructions

Angular 22 app, TypeScript 6. Embeds a React/Excalidraw canvas via a custom element (see `board/`); a Yjs client is not yet wired in. The shell (`App` component, header + `router-outlet`) has a single route rendering `Board` (`src/app/board/`).

See `docs/specs/frontend.md` and `docs/adr/0002-typescript-version-split.md`.

## Login

Every page needs a login (`src/app/auth/`, docs/specs/frontend.md "Login", ADR 0016): components use `SessionService`, never the login library directly, and tests use `provideFakeSession()` (`auth/testing.ts`) so no Keycloak is needed. Tokens are kept in memory by `TokenSafeStorage`; never move them to `localStorage` or `sessionStorage`, and keep `provideLogin()` the only place that registers the storage (it must come after `provideAuth`). The access token goes to `/api` only (`SECURE_ROUTES`). The login settings come from `/auth-config.json` (nginx from `OIDC_ISSUER_URL` / `OIDC_CLIENT_ID` / the optional `AUTH_IDP_HINT`, `public/auth-config.json` for `ng serve`, whose authority `proxy.conf.mjs` replaces with the Keycloak of this checkout's stack from `scripts/dev-stack-config.mjs`: 8091 with `ELYSION_PORT_OFFSET=10`, 8081 without one, #902; the same place as `proxy.conf.mjs`'s `/api` and `/yjs` ports, next to `pnpm dev:env`). In the dev stack log in as the realm's dev user (README).

## UI style guide

Before changing UI, read the root guide `docs/STYLEGUIDE.md` (tokens in `packages/design-tokens/tokens.css`), then the matching file in `docs/styleguide/` when its condition applies. The guide is binding: a deviation needs a reason in the PR description.

## Commands

```sh
pnpm --filter @elysion/frontend start   # dev server
pnpm --filter @elysion/frontend build   # builds the canvas element bundle first, then ng build — see below
pnpm --filter @elysion/frontend exec ng test --watch=false
```

## Conventions

- Standalone components only (no NgModules) — this is the Angular CLI default for new components; keep it that way.
- A component's template is a `.html` file next to it (`templateUrl`), never an inline `template:` (oxlint's `@angular-eslint/component-max-inline-declarations` with `template: 0`; test hosts in `*.spec.ts` may keep theirs). Inline `styles` are fine.
- **Lint** (`pnpm --filter @elysion/frontend lint`): oxlint with `.oxlintrc.json` (the root rules plus the Angular class rules through the `@angular-eslint/eslint-plugin` JS plugin), then ESLint on `src/**/*.html` (`eslint.config.mjs`, the template and accessibility rules; ESLint never reads `.ts`), then the **lint probe**: `lint-probe/` holds a component and a template with deliberate violations (ignored by the regular run and the build) and `lint-probe/probe.test.mjs` fails when oxlint or ESLint stops reporting one of them, for example after an update of oxlint, its JS plugin support or oxlint-tsgolint. Change the probe and the expected rules together. A template finding that does not apply gets `<!-- eslint-disable-next-line <rule> -- <reason> -->` above the element.
- Package name is `@elysion/frontend`, not `frontend` — the workspace filter and Dockerfile depend on this.
- TypeScript stays on 6.x: before bumping it, read [workspace.md](../../docs/agents-md-refs/workspace.md) and `docs/adr/0002-typescript-version-split.md`.
- Don't add SSR — this app is scaffolded with `--ssr=false` and the Dockerfile serves a static build through nginx (`nginx.conf` has the SPA `try_files` fallback).
- The `<elysion-canvas>` custom element (from `apps/frontend-canvas`) is loaded at runtime via a `<script>` tag pointed at `/canvas/elysion-canvas.js` (see `board/canvas-element-loader.ts`), not bundled into the Angular build — that file is produced by `apps/frontend-canvas`'s `build:element` script and copied into `public/canvas/` by this package's `prebuild` script (npm lifecycle hook, runs automatically before `pnpm --filter @elysion/frontend build`; does **not** run if you invoke `ng build` directly via `exec`).

## Docker

Build from the repo root: `docker build -f apps/frontend/Dockerfile -t elysion-frontend .` — the build stage copies both `apps/frontend` and `apps/frontend-canvas`, runs `pnpm install --filter @elysion/frontend... --filter @elysion/frontend-canvas...` against the workspace root, then `pnpm --filter @elysion/frontend build` (which builds the canvas element bundle first via the `prebuild` hook, then `ng build`); the runtime stage is nginx serving `dist/frontend/browser`.

## Verifying changes

`ng test --watch=false` must pass, then `pnpm --filter @elysion/frontend build` must succeed (use this, not `exec ng build`, so the canvas bundle actually gets copied in). For anything touching routing or the shell, also run `ng serve` and check the page in a browser — type-checking doesn't catch broken UI.

## Localization (#738)

English is the source, German the second language. Mark every visible string (`i18n` / `i18n-<attribute>` with a custom id like `@@topbar.export.button`, or `$localize` in TypeScript), run `pnpm --filter @elysion/frontend i18n:extract`, add the German text to `src/locale/messages.de.xlf`; `src/locale/locale.spec.ts` and the production build fail on a missing one. The build makes one copy per language (`dist/frontend/browser/en|de`), nginx picks it by the `elysion_lang` cookie, else `Accept-Language`. `LanguageService` (`src/app/shared/language.ts`) is the language of the running copy and the switch in the user menu; the canvas gets it as the `locale` attribute. See `docs/specs/frontend.md`, "Localization".
