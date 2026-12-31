# apps/frontend-canvas: the element contract and collaboration

The attributes, events, methods and properties of `<elysion-canvas>` are in "Top bar and the element contract" of [the frontend spec](../specs/frontend.md) and in `apps/frontend-canvas/src/element.tsx` ([ADR 0010](../adr/0010-shell-controls-the-canvas.md)).

- A new capability the shell needs is a new event or method there, with a test on both sides.
- An import (`board-io.ts`) replaces the scene with tombstones for the old elements, never by just dropping them.
- Specs of the PDF export stub `getBBox` for jsdom.
- The root fills the element it is in (`position: absolute; inset: 0`), so the host must size `<elysion-canvas>`.

## Following, presenting, the agenda and offline work

The behavior is in "Following and presenting", "Facilitation: agenda" and "Working through an outage" of the frontend spec.

- A viewer's write to `session.presenter` or `session.agenda` is refused by the realtime service, not by the canvas.
- Tests of offline work use `fake-indexeddb` (`offline-work.spec.ts`): close every `OfflineWork` (`destroy()`) before deleting its databases, or the deletion waits.
- The IndexedDB databases of offline work and of the images that wait for their upload hold board content: the shell deletes them at logout (`clearOfflineStores`).
