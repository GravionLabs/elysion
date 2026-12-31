# apps/bff — Agent Instructions

NestJS Backend-for-Frontend: UI-facing aggregation over the business backend and the token exchange for the realtime WebSocket handshake.

See `docs/specs/bff.md` and `docs/adr/0001-gateway-and-bff.md`. Before running it on a second dev stack, read [dev-stack.md](../../docs/agents-md-refs/dev-stack.md).

## Conventions

- `"files": ["dist"]` in `package.json` (also of `apps/realtime`) matters — the Dockerfile uses `pnpm deploy --prod`, which packs by `files`/gitignore rules like `npm pack`; without it, `dist/` (gitignored) is silently excluded from the deployed output.

## Board endpoints

The e2e tests start `test/fake-business-backend.ts`, a small in-memory copy of the Board API with the same routes and status codes: keep it in step with the endpoints of the business backend (its `Endpoints/`).

## Authentication

`src/auth/` (docs/specs/bff.md, "Authentication"). A handler that needs the caller's token takes `@AccessToken()` and passes it on; the business backend decides what the user may do, the BFF does not re-derive roles. Tests never reach a live Keycloak: `test/test-auth.ts` signs tokens with a local key pair, and e2e tests `overrideProvider(TokenVerifier).useValue(testVerifier())`. Never weaken the verifier (algorithm, issuer, audience, expiry) for a test or a local run. The public API (`/public/v1`, ADR 0033) is the one place that accepts personal access tokens (`elp_...`) and integrations: its controllers say `@PublicApi()` and each route `@RequireScope(...)` (`src/auth/public-api.ts`). Never put `@PublicApi()` on a browser route. e2e tests set `upstream.credentials` of the fake backend. A public route (`src/public-api/`, #852) says `@PublicRoute({ scope, summary, status, type, example })`, passes the token on to the backend (never answer from the guard's cached credential alone: a revoke must reach the backend), and answers errors as problem details (the global `ProblemDetailsFilter` does it for `/public/`). `test/openapi-contract.ts` checks an e2e answer against `docs/api/openapi.v1.json`.

## WS tokens and shared types

`src/realtime/` issues the board-scoped WS token (docs/specs/identity.md): it checks the caller's role with the business backend first and never signs a token for a caller without one. The token's shape (claims, issuer, audience, algorithm, roles, close codes) is defined once in `packages/shared-types` and imported from `@elysion/shared-types`; change it there, not here ([workspace.md](../../docs/agents-md-refs/workspace.md)).

## Logging

`src/logging/` ([ADR 0025](../../docs/adr/0025-structured-logging-and-log-viewer.md), spec "Logging"): put values in fields, not in the message; for a field of the request, log through `request.log`. A call to the business backend forwards the request id by itself (`currentRequestId()`); a new outgoing client does the same. A test that reads the output overrides the `LOG_STREAM` provider (`test/logging.e2e-spec.ts`).

## Configuration

`src/config/`: read configuration only through `AppConfigService`, never from `process.env`; a new variable goes into `AppConfig`, `validateEnv`, its spec, `.env.example`, the table in `docs/specs/bff.md` and (if the container needs it) the compose file. For local runs `pnpm setup:env` (also run by `pnpm dev:infra`) creates `apps/bff/.env` (git-ignored) from `.env.example` with a random `WS_TOKEN_SECRET`. The tests get their `WS_TOKEN_SECRET` from `vitest.config*.ts`.

## Verifying changes

Build, then actually run it (`node dist/main.js`) and hit the relevant endpoint with `curl` — don't stop at "it compiles". For anything touching the Dockerfile, do a real `docker build` + `docker run` + `curl` against the container.
