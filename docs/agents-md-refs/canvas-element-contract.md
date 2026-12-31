# apps/frontend-canvas: the element contract

The attributes, events, methods and properties of `<elysion-canvas>` are in "Top bar and the element contract" of [the frontend spec](../specs/frontend.md) and in `apps/frontend-canvas/src/element.tsx` ([ADR 0010](../adr/0010-shell-controls-the-canvas.md)).

- A new capability the shell needs is a new event or method there, with a test on both sides.
- An import (`board-io.ts`) replaces the scene with tombstones for the old elements, never by just dropping them.
- Specs of the PDF export stub `getBBox` for jsdom.
- The root fills the element it is in (`position: absolute; inset: 0`), so the host must size `<elysion-canvas>`.
