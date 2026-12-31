# apps/realtime — Agent Instructions

NestJS WebSocket gateway for Yjs CRDT sync and Redis-backed presence (cursors/avatars). Board documents are persisted through the business backend (`BUSINESS_BACKEND_URL`, default `http://localhost:5174`): **without the backend running, no board opens** (connections are closed with 1011). On the host it runs on 3001 (`PORT`, the port of the Angular proxy) with Valkey on 6380 (`REDIS_URL`); for a second dev stack (`ELYSION_PORT_OFFSET`) `pnpm setup:env` writes the moved ports into a new `.env` (`scripts/dev-stack-config.mjs`); before running one, read [dev-stack.md](../../docs/agents-md-refs/dev-stack.md). TypeScript **6**, not 7 (`docs/adr/0002-typescript-version-split.md`).

See `docs/specs/realtime.md`.

## Commands

```sh
pnpm --filter @elysion/realtime start
pnpm --filter @elysion/realtime run build
pnpm --filter @elysion/realtime test
```

## WebSocket adapter

Uses `@nestjs/platform-ws` (plain `ws`), **not** `@nestjs/platform-socket.io` — the real client will be a plain Yjs WebSocket connection, not a Socket.IO client. The adapter is wired explicitly in `src/main.ts` via `app.useWebSocketAdapter(new WsAdapter(app))`; new gateways don't need to repeat this, it's app-wide.

`src/yjs/yjs.gateway.ts` is the Yjs CRDT sync gateway (Feature #16) — one `Y.Doc` per board id (`YjsRoomRegistry`), joined via `ws://.../yjs?board=<board-id>` (query param, not a path segment — see `docs/specs/realtime.md` for why).

## Authentication

Every `/yjs` connection needs `?token=` (the BFF's board-scoped WS token): `src/auth/` verifies it locally and `YjsGateway.admit` closes with 4401 (no usable token) or 4403 (token for another board) before the board is loaded; the verified `sub` and `role` are in `YjsRoom.memberBySocket`. The token contract lives in `packages/shared-types` (rebuild it with `pnpm --filter @elysion/shared-types build` after editing). The service does not start without `WS_TOKEN_SECRET` and `INTERNAL_API_SECRET`: `pnpm setup:env` (also run by `pnpm dev:infra`) creates `.env` for local runs; tests get theirs from `vitest.config*.ts`, and `test/ws-token.ts` signs tokens (`boardUrl(base, boardId, options)` builds a connection URL) so an e2e client is one call. Never accept a connection without a token "for testing". The calls to the business backend's internal document API carry a service token the service signs itself (`InternalTokenSigner`, `INTERNAL_API_SECRET`, ADR 0017): `HttpDocumentStore` takes the signer, tests give it a test secret. A viewer's sync step 2 and update messages are applied in `YjsGateway.handleMessage` only when `viewerMayApply` (`src/yjs/viewer-writes.ts`) finds that they change nothing but `session.comments` (#733); everything else is dropped (a client that keeps writing is closed with 4403 after `MAX_DROPPED_VIEWER_WRITES`). Widening what a viewer may write means widening that allowlist and its tests, nothing else; any new message type that changes the document must get a check of the same kind.

## Membership of an open socket

`src/membership/`: `MembershipWatcher` asks `MembershipSource` (`HttpMembershipSource`: the backend's internal `access` endpoint) every `MEMBERSHIP_RECHECK_MS` (default 15000, `0` is off) what role each connected person has and closes (4403) or lowers their sockets (#772); an error changes nothing. The e2e suites switch it off (`startInstance` overrides `MEMBERSHIP_OPTIONS` with `intervalMs: 0`); `test/membership.e2e-spec.ts` turns it on with a fake source (the fourth argument of `startInstance`). A WS token with a `jti` is single-use: `RedisReplayGuard` in `WsTokenVerifier` (`elysion:wsjti:*`), `signWsToken(..., { jti })` in the tests.

## Tests

The wire formats and the behavior are in `docs/specs/realtime.md`. Unit tests put several registries on one `FakeRedisBus` (`src/testing/fake-redis.ts`). The e2e suites use `SyncClient` and `startInstance` of `test/helpers.ts`, with an `InMemoryDocumentStore` in place of the backend. `test/document-relay.e2e-spec.ts` runs two real instances against the shared Valkey.

## Logging

`src/logging/` ([ADR 0025](../../docs/adr/0025-structured-logging-and-log-viewer.md), spec "Logging"): `nestjs-pino` with the shared options of `@elysion/node-logging`; Nest's `Logger` goes through it (`main.ts` calls `useLogger`). A line made while a connection's callback runs carries the connection's `requestId` and `userId` by itself (the `ConnectionContext` of `YjsGateway`); a callback of a socket that is registered by hand has to enter the context again (`runInConnection`). Put values in fields, never a token, a header, a URL with its query, a connection string or a secret in a message or a field. A test that reads the output passes a stream to `startInstance` (`test/logging.e2e-spec.ts`).

## Verifying changes

`pnpm --filter @elysion/realtime run test:e2e` boots the real Nest app (with `WsAdapter`, actually listening) and drives it with real WebSocket clients — `test/yjs.e2e-spec.ts` is the pattern to extend for new gateway behavior, not mocks. For anything WS-related, also build and run (`node dist/main.js`) and connect with a real WebSocket client by hand at least once — an e2e test proves the protocol works, not that the process actually boots standalone. For Dockerfile changes, do a real `docker build` + `docker run` + WS round-trip against the container.
