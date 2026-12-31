# apps/business-backend — Agent Instructions

ASP.NET Core Web API, .NET 10. Domain logic, persistence (Postgres via EF Core), templates, exports. Internal-only — no direct internet exposure, reached via the gateway/BFF only.

See `docs/specs/business-backend.md` and `docs/adr/0003-net10-business-backend.md`.

## Running and tests

- Run it from this directory with `dotnet run --project src/Elysion.BusinessBackend.Api` (Postgres must be running: `pnpm dev:infra` from the repo root). Before running it on a second dev stack of another worktree, read [dev-stack.md](../../docs/agents-md-refs/dev-stack.md).
- The tests are NUnit (`dotnet test`): unit tests cover the `*Rules` classes; host tests (`WebApplicationFactory<Program>` with the in-memory EF provider, see `ApiFactory`) cover the flows; repository tests use SQLite ([ADR 0015](../../docs/adr/0015-business-backend-repositories.md), amendment).

## Conventions

- Don't suppress an analyzer warning without a reason. A rule is lowered only with a reason next to it in `.editorconfig`; a single case may get a `#pragma warning disable` with its reason, as `UserRepository` does for `CA1862` (EF translates `ToLower()`, not the `StringComparison` overloads).
- Endpoints are **minimal APIs**, no MVC controllers ([ADR 0012](../../docs/adr/0012-minimal-apis-in-the-business-backend.md)). Endpoints and services never take `ElysionDbContext` ([ADR 0015](../../docs/adr/0015-business-backend-repositories.md)).
- **Logging** ([ADR 0025](../../docs/adr/0025-structured-logging-and-log-viewer.md), spec "Logging"): Serilog, JSON lines with a `requestId` and the token's `sub` as `userId`. Log with `ILogger<T>` and `[LoggerMessage]` methods and put values in named placeholders. A new log property comes out in camel case; `LoggingTests` shows how to read the output (a `ILogEventSink` registered in the test host).
- Use the injected `TimeProvider`, not `DateTimeOffset.UtcNow`, so tests can control time.

## Read before

- Before adding or changing an endpoint, its authentication or authorization, or anything that gives, changes or takes away access (audit log), read [backend-endpoints.md](../../docs/agents-md-refs/backend-endpoints.md).
- Before adding or changing an entity, a repository, a query, a migration, a guard clause or the Postgres version, read [backend-data.md](../../docs/agents-md-refs/backend-data.md).

## Docker

The build context is this directory, not the repo root: `docker build -t elysion-business-backend apps/business-backend`.

## Verifying changes

`dotnet build`, then actually run it and hit `/health` (and any new endpoint) with `curl`. For anything touching the DbContext/entities, apply the migration against the real docker-compose Postgres and check the resulting schema (`psql -U elysion -d elysion -c '\dt'`), not just that the migration file was generated. For Dockerfile changes, do a real `docker build` + `docker run` on the compose network.
