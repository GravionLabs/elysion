# apps/frontend-canvas — Agent Instructions

React + Excalidraw canvas: a standalone Vite dev app (`src/main.tsx`) and the custom element `<elysion-canvas>` (`src/element.tsx`) that `apps/frontend` embeds.

See `docs/specs/frontend.md`.

## Conventions

- Keep canvas logic in `CanvasApp` (or components it owns), not duplicated across the two entry points.
- `yjs/` wires the scene to `apps/realtime`'s sync gateway: read "Yjs client integration" in `docs/specs/frontend.md` before touching it.
- Before touching `vite-plugin-excalidraw-no-grid.ts` (an Excalidraw update can fail the build there), read "The grid" in `docs/specs/frontend.md`.

## Look and feel

The canvas follows ariadne's design: see "Theming", "Bottom toolbar" and "Canvas element style" in `docs/specs/frontend.md`. Sticky notes in the dark theme: the document keeps the stored light colors, the binding maps at the boundary and exports go through `colorsForExport` (#737). The dev entry accepts `?theme=light|dark` for checking both themes.

## The library

The user's Excalidraw library lives in local storage (`library-store.ts`) and `CanvasApp` adds the library the library site sends back in `#addLibrary=…` (allowed hosts only, the same two the CSP opens); not `useHandleLibrary`, see "The library" in `docs/specs/frontend.md`. A change to the allowed hosts is a change to `apps/frontend/security-headers.sh` too. `apps/e2e/tests/library.spec.ts` stubs the library site.

## Localization

Every new user-visible string (label, title, aria-label, placeholder, hint, error the canvas raises) goes into both dictionaries of `src/i18n.tsx` (`en` and `de`), not inline; see "Localization" in `docs/specs/frontend.md`.

## Flaky tests

A test that passes alone and fails in `pnpm test` is a timing problem under load: do not retry it. To check it after a change, run it in a loop with the CPU busy.

## Read before

- Before changing an attribute, event, method or property of `<elysion-canvas>`, export, import, board files, voting, comments, the read-only mode, following, presenting, the agenda, working offline or the Yjs document's `session` map, read [canvas-element-contract.md](../../docs/agents-md-refs/canvas-element-contract.md).
- Before changing `src/pdf-import/`, the pdf.js version or `vite.element.config.ts`, read [canvas-pdf-import.md](../../docs/agents-md-refs/canvas-pdf-import.md).

## Verifying changes

For anything touching `yjs/`, verify by hand, not only with `vitest`: run the business backend and `apps/realtime` for real, open the same board in two browser tabs and confirm an edit in one appears in the other — including _moving_ an element that already synced, in both directions. The tabs are the shell's, or the dev entry with the board, the gateway and a WS token (`http://localhost:5173/?board=<id>&yjs=ws://localhost:3001/yjs&token=<ws token>`, see the head of `src/main.tsx`).
