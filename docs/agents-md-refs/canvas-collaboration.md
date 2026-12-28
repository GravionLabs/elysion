# apps/frontend-canvas: following, presenting, agenda and offline work

## Following and presenting (#848)

`presence/follow.ts` follows a person's viewport (published in the awareness, `presence.ts`) or the presenter's (`session.presenter` of the document, `facilitation/presenter.ts`) and obeys `session.summon`; `FollowOverlay` draws the frame and the `role="status"` pill. The element has `follow(userId)`, `stopFollowing()`, `followPresenter()`, `startPresenting()`, `stopPresenting()`, `summonEveryone()` and fires `follow`. The awareness `user.id` is the host's `user-id`, so tabs of one person are one person. Details and the rules (which tab, stale entries, late joiners) are in "Following and presenting" in [the frontend spec](../specs/frontend.md). A viewer's write to `session.presenter` is refused by the realtime service, not by the canvas.

## The agenda (#849)

`facilitation/agenda.ts` keeps the workshop's agenda in the document's `session.agenda` (a plain `{ items }` written as a whole, ADR 0020's reasoning) and runs an item with the shared timer in one transaction (`runItem`, `runNext`); `AgendaPanel.tsx` is the panel (canvas menu, Facilitation, and `Alt+A`, caught like `Alt+H`), and `CanvasApp` brings everybody to an item's frame through `summonEveryone` (#848). The plan travels in an `.excalidraw` file under `elysionAgenda` (templates; `importFile` resets the run), and the export option `agenda` puts it on the first PDF page. A viewer's write to it is refused by the realtime service. See "Facilitation: agenda" in [the frontend spec](../specs/frontend.md).

## Working offline (#735)

`src/yjs/offline-work.ts` keeps the document in IndexedDB (`y-indexeddb`, database `elysion-board:<boardId>:<generation>`) from the moment the connection breaks after the board was loaded, applies it on the next open and removes it once synced; `CanvasApp` wires it to the client (`synced`, `disconnected`, `onStaleCopy`) and the element fires `offline` (`{ offline, since, pending, stored, sent }`; `stored` is true only once the device store is loaded). Tests use `fake-indexeddb` (`offline-work.spec.ts`); close every `OfflineWork` (`destroy()`) before deleting its databases or the deletion waits. The databases hold board content: the shell deletes them at logout (`clearOfflineStores`). The bytes of images that wait for their upload are in a database of their own, `elysion-waiting-images` (`waiting-images.ts`, `waiting-image-storage.ts`, #1151), which the shell deletes too. See "Working through an outage" in [the frontend spec](../specs/frontend.md).
