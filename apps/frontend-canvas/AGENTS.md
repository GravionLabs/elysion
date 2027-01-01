# apps/frontend-canvas

- Put canvas logic into `CanvasApp` or a component it owns, not into an entry point (`src/main.tsx`, `src/element.tsx`).
- Every new user-visible string goes into both dictionaries of `src/i18n.tsx` (`en` and `de`), not inline.
- Never change a document of `src/fixtures/stored-documents/` that a release carries. When a test fails for one, the code no longer reads what that release stored: fix the code.
- Never give a retry to a test that passes alone and fails in `pnpm test`: it is a timing problem under load.
- Check for a change in `src/yjs/`: run the business backend and `apps/realtime`, open one board in two tabs and see an edit of one in the other, in both directions, also the move of an element that already synced.
- The static demo (`src/demo/`, `demo.html`, `vite.demo.config.ts`): `pnpm build:demo` writes `dist-demo/`, which any static web server serves from any sub-folder. It uses only the public methods and events of `<elysion-canvas>`, and its strings are in `src/demo/strings.ts` (`en` and `de`), not in `src/i18n.tsx`. Check a change of it by opening the served folder in a browser.
