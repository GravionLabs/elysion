# apps/realtime

- Keep every Valkey key and channel prefixed with `elysion:`.
- To widen what a viewer may write, widen the allowlist of `viewerMayApply` (`src/yjs/viewer-writes.ts`) and its tests, nothing else. A new message type that changes the document gets a check of the same kind.
- Check: `pnpm --filter @elysion/realtime run test:e2e` drives the real app with real WebSocket clients; extend `test/yjs.e2e-spec.ts` for new gateway behavior, not mocks. For a WebSocket change also run `node dist/main.js` and connect a real client once. After a change of the Dockerfile, build and run the image.
