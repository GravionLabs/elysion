# apps/realtime — Agent Instructions

NestJS WebSocket gateway for Yjs CRDT sync and Redis-backed presence (cursors/avatars). Board documents are persisted through the business backend: **without the backend running, no board opens** (connections are closed with 1011).

See `docs/specs/realtime.md`. Before running it on a second dev stack, read [dev-stack.md](../../docs/agents-md-refs/dev-stack.md).

## Conventions

- Keep every Valkey key and channel prefixed with `elysion:`.

## Authentication

Every `/yjs` connection needs `?token=` (the BFF's board-scoped WS token); never accept a connection without a token "for testing". The token contract lives in `packages/shared-types` ([workspace.md](../../docs/agents-md-refs/workspace.md)). A WS token with a `jti` is single-use: `RedisReplayGuard` in `WsTokenVerifier` (`elysion:wsjti:*`), `signWsToken(..., { jti })` in the tests. Tests get their secrets from `vitest.config*.ts`, and `test/ws-token.ts` signs tokens (`boardUrl(base, boardId, options)` builds a connection URL) so an e2e client is one call. The calls to the business backend's internal document API carry a service token the service signs itself (`InternalTokenSigner`, `INTERNAL_API_SECRET`, ADR 0017): `HttpDocumentStore` takes the signer, tests give it a test secret. A viewer's sync step 2 and update messages are applied in `YjsGateway.handleMessage` only when `viewerMayApply` (`src/yjs/viewer-writes.ts`) finds that they change nothing but `session.comments` (#733). Widening what a viewer may write means widening that allowlist and its tests, nothing else; any new message type that changes the document must get a check of the same kind.

## Tests

The wire formats and the behavior are in `docs/specs/realtime.md`. Unit tests put several registries on one `FakeRedisBus` (`src/testing/fake-redis.ts`). The e2e suites use `SyncClient` and `startInstance` of `test/helpers.ts`, with an `InMemoryDocumentStore` in place of the backend. They switch the recheck of memberships (`src/membership/`) off; `test/membership.e2e-spec.ts` turns it on with a fake source (the fourth argument of `startInstance`). `test/document-relay.e2e-spec.ts` runs two real instances against the shared Valkey.

## Logging

`src/logging/` ([ADR 0025](../../docs/adr/0025-structured-logging-and-log-viewer.md), spec "Logging"): put values in fields, not in the message. A line made while a connection's callback runs carries the connection's `requestId` and `userId` by itself (the `ConnectionContext` of `YjsGateway`); a callback of a socket that is registered by hand has to enter the context again (`runInConnection`). A test that reads the output passes a stream to `startInstance` (`test/logging.e2e-spec.ts`).

## Verifying changes

`pnpm --filter @elysion/realtime run test:e2e` boots the real Nest app (with `WsAdapter`, actually listening) and drives it with real WebSocket clients — `test/yjs.e2e-spec.ts` is the pattern to extend for new gateway behavior, not mocks. For anything WS-related, also build and run (`node dist/main.js`) and connect with a real WebSocket client by hand at least once — an e2e test proves the protocol works, not that the process actually boots standalone. For Dockerfile changes, do a real `docker build` + `docker run` + WS round-trip against the container.
