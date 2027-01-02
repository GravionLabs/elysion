# ADR 0022: The documentation site: Astro Starlight on GitHub Pages, with `docs/` as the only source

- Status: Accepted, amended by #1032 (Astro Starlight with `@gravionlabs/helix-starlight` instead of VitePress), by #1334 (the site carries a demo of the canvas) and by [ADR 0041](0041-a-demo-of-the-whole-app-in-the-browser.md) (a demo of the whole app takes its place)
- Date: 2026-10-07
- Builds on: [ADR 0021](0021-versioning-and-releases.md), the documentation site of [ariadne](https://github.com/GravionLabs/ariadne)

## Context

Elysion's documentation is Markdown in `docs/` (specs, ADRs, the roadmap, the self-hosting page), written to be read on GitHub. Somebody
who only wants to know what Elysion is, or how to run it, should not need a clone. A second copy of the text would drift, so the
Markdown in the repository has to stay the single source. A live demo of the application cannot be a static site (it needs the services),
so the site is documentation only; the demo is `pnpm demo`.

Amended by #1334: the canvas alone can run as a static page, with a board server inside the browser (#1333). The site carries that demo of
the canvas, without services; the full application still needs `pnpm demo`.

Amended by [ADR 0041](0041-a-demo-of-the-whole-app-in-the-browser.md) (#1348): the whole app can run as a static page too, with a demo backend
inside the browser, so the statement above that a live demo of the application needs the services no longer holds. `pnpm demo` stays the way to
run Elysion with its real services.

## Decision

1. **Astro Starlight in `apps/site`** (`@elysion/site`, private, a pnpm workspace project) with the shared theme `@gravionlabs/helix-starlight`, which keeps the look of the VitePress default theme. A content collection with the `glob` loader reads `../../docs` in place (`src/content.config.ts`): nothing is copied. The site contains
   every page of `docs/` (the landing page, `self-hosting.md`, `roadmap.md`, the specs, the ADRs); `docs/brand` is left out (`pages.mts`). The addresses are those of the VitePress site (`build.format: "preserve"`, `trailingSlash: "never"`: `specs/bff.html`).
2. **The sidebar is read from the folders:** the specs in a fixed order (`sidebar.mts`), the ADRs by their number and their first heading, so a new ADR needs no change to the site.
3. **Links to files the site does not contain** (the README, an app's `AGENTS.md`, `infra/`, a document the site leaves out) are rewritten to
   `https://github.com/GravionLabs/elysion/blob/main/<path>` (`tree/main` for a folder) by a small remark plugin (`repo-links.mts`, with tests), which also turns a link to another page (`../self-hosting.md`) into its address. The Markdown is
   unchanged, so the same links work on GitHub and on the site. A link to something that does not exist is left alone, and `starlight-links-validator` **fails the build**. `pnpm build` at the root builds the site (a few seconds), so CI catches a broken link in any pull request.
4. **Documents are plain Markdown for both readers:** a word in angle brackets outside code (`<name>`) is a tag to the site's compiler (and to GitHub), so write it in code or as `&lt;name&gt;`.
5. **The icon** has one source, `apps/frontend/public/icon.svg`, copied to `apps/site/public` (git-ignored) before every build, with `docs/api/openapi.v1.json`, which the API reference page links to as a download.
6. **The one page with a component** is `docs/api/reference.mdx`: it imports `OpenApiReference.astro`, which renders the OpenAPI document at build time. It is MDX because Markdown cannot import a component; GitHub shows its source.
7. **Published on GitHub Pages** at `https://gravionlabs.github.io/elysion/` by `.github/workflows/pages.yml`, which calls the shared `pages.yml` of GravionLabs/ci (amended 2026-12-15, #1031): pull requests that touch the site or `docs/` build it; only a push to `main` deploys (a manual run only builds), and only while
   the repository variable `DEPLOY_PAGES` is `true`, with Pages set to the source "GitHub Actions" (settings that belong to the repository's owner).
8. **The live demo** is below `<base>/demo/` (added by #1334): `scripts/prepare.mjs` builds the demo of the whole app
   ([ADR 0041](0041-a-demo-of-the-whole-app-in-the-browser.md), #1351; before it, the demo of the canvas alone) with `build:demo`
   of `apps/frontend` and copies it to `public/demo`; `@elysion/frontend` is a workspace dev dependency of the site. The
   documents link to its public address, which the site turns into the demo below its `base`. The link check leaves the demo out
   (it is not a page); the test of the build checks it. `pages.yml` also runs for changes of `apps/frontend/`,
   `apps/frontend-canvas/`, `packages/design-tokens/` and the scenes of the built-in templates
   (`apps/business-backend/src/Elysion.BusinessBackend.Api/Templates/**/*.excalidraw`, amended 2027-01-02, #1366: the
   English scenes in `Templates/`, the German ones in `Templates/de/`, the workshop templates in `Templates/workshops/en/`
   and `Templates/workshops/de/`).

## Consequences

- The site is not live until the owner sets `DEPLOY_PAGES` to `true` and the Pages source to "GitHub Actions" in the repository settings.
- Search is Pagefind, built into the site (no external service); the site has no analytics.
- `astro`, `@astrojs/starlight`, `@gravionlabs/helix-starlight` and `starlight-links-validator` replace `vitepress` in the lockfile. `@gravionlabs/helix-starlight` is pinned to one version and listed in `minimumReleaseAgeExclude` (the first version with the phone header fix, helix#1642).
- The pull request checks of the shared `pages.yml` run on pull requests to `main` and `release/**`; a dry run of the deploy (`gh workflow run pages.yml --ref <branch>`) is the owner's.
