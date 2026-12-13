# apps/e2e: three browsers

`playwright.config.ts` has the projects `chromium`, `firefox` and `webkit` (#968); `pnpm test:browser` runs every test in all three, `--project=firefox` one. CI installs all three (`container.yml`).

A failure that shows in one project only is a bug of the app or a test that relies on Chromium behavior (clipboard, drag and drop, download events): fix the app, or make the test not depend on it. Do not skip a project without a line under "Skipped" here naming the test and the reason.

## Known differences

- WebKit on Linux is Playwright's own build, not Safari; it has no GPU and is the slowest, so its timing-bound tests (the reconnect and the shared timer) are the first to be flaky: make them wait for a state, not for a time.
- The `--no-sandbox` argument and the Chrome-only `E2E_CHROME_PATH` are not passed to Firefox and WebKit.
- Firefox: axe reads ARIA element reflection (`ariaLabelledByElements`), after which a DOM update crashes Playwright's Firefox ("Page crashed"); `expectAccessible` removes those properties first, so axe reads the attributes. A synthetic `paste` gets its files only through `Object.defineProperty(event, 'clipboardData', …)` (`image-drop.spec.ts`): Firefox's `ClipboardEvent` constructor keeps the strings only.
- WebKit: fast mouse moves (`mouse.move` with `steps`) reach Excalidraw only in part and a drag ends short; drag with `glide` (one frame per step) where the end point matters. Its 2D canvas has no `filter` (`dark-sticky.spec.ts` reads that pixel from a screenshot) and it compresses PNGs better (check an export's pixels, not its byte size). `expectAccessible` waits for CSS transitions to end, which a theme switch starts.

## Skipped

- `performance.spec.ts` runs in Chromium only (Fast 3G is emulated over the Chrome DevTools Protocol).
