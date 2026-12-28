# apps/business-backend — Agent Instructions

ASP.NET Core Web API, .NET 10. Domain logic, persistence (Postgres via EF Core), templates, exports. Internal-only — no direct internet exposure, reached via the gateway/BFF only.

See `docs/specs/business-backend.md` and `docs/adr/0003-net10-business-backend.md`.

## Layout

- `Elysion.BusinessBackend.slnx` — solution file
- `src/Elysion.BusinessBackend.Api/` — the Web API project
- `tests/Elysion.BusinessBackend.Tests/` — NUnit tests (`dotnet test`). Unit tests cover the rules of invitations, access tokens, votings, webhook attempts and board file uploads (`InvitationRules`, `AccessTokenRules`, `VotingRules`, `WebhookAttemptRules`, `BoardFileUploadRules`); host tests (`WebApplicationFactory<Program>` with the in-memory EF provider, see `ApiFactory`) cover the flows, with a success and a refusal for the first three, and the rules of the other endpoints; repository tests use SQLite ([ADR 0015](../../docs/adr/0015-business-backend-repositories.md), amendment)
- `Directory.Packages.props` — **all** package versions: add `<PackageVersion Include="..." Version="..." />` here, then `<PackageReference Include="..." />` (no version) in the `.csproj`.
- `Directory.Build.props` — shared TFM/nullable/warnings-as-errors settings for every project under this directory.
- `dotnet-tools.json` — local tool manifest. Use `dotnet tool run dotnet-ef ...`, not a global install.

## Commands

The root `pnpm` scripts cover build, test and formatting (root `AGENTS.md`). Inside this directory:

```sh
dotnet build
dotnet test
dotnet run --project src/Elysion.BusinessBackend.Api --no-launch-profile --urls http://localhost:5080

# migrations (Postgres must be running: pnpm dev:infra from repo root)
dotnet tool run dotnet-ef migrations add <Name> \
  --project src/Elysion.BusinessBackend.Api --startup-project src/Elysion.BusinessBackend.Api \
  --output-dir Data/Migrations
dotnet tool run dotnet-ef database update \
  --project src/Elysion.BusinessBackend.Api --startup-project src/Elysion.BusinessBackend.Api
```

The connection string is in `appsettings.Development.json` (`ConnectionStrings:Elysion`), pointing at `localhost:5432` (the `postgres` service, port published by `pnpm dev:infra`). On a second dev stack of another worktree (`ELYSION_PORT_OFFSET`), run `eval "$(pnpm --silent dev:env)"` and then `dotnet run --no-launch-profile` without `--urls`; before changing how that stack is set up, read [dev-stack.md](../../docs/agents-md-refs/dev-stack.md).

## Conventions

- Fix an analyzer warning (`TreatWarningsAsErrors` is on), don't suppress it without a reason. A rule is lowered only with a reason next to it in `.editorconfig`; a single case may get a `#pragma warning disable` with its reason, as `UserRepository` does for `CA1862` (EF translates `ToLower()`, not the `StringComparison` overloads).
- Endpoints are **minimal APIs**, no MVC controllers ([ADR 0012](../../docs/adr/0012-minimal-apis-in-the-business-backend.md)). Endpoints never take `ElysionDbContext` ([ADR 0015](../../docs/adr/0015-business-backend-repositories.md)).
- **Logging** ([ADR 0025](../../docs/adr/0025-structured-logging-and-log-viewer.md), spec "Logging"): Serilog, JSON lines with a `requestId` and the token's `sub` as `userId`. Log with `ILogger<T>` and `[LoggerMessage]` methods, put values in named placeholders and never a token, a header, a connection string or a secret in a message or a property. A new log property comes out in camel case; `LoggingTests` shows how to read the output (a `ILogEventSink` registered in the test host).
- Use the injected `TimeProvider`, not `DateTimeOffset.UtcNow`, so tests can control time.

## Read before

- Before adding or changing an endpoint, its authentication or authorization, or anything that gives, changes or takes away access (audit log), read [backend-endpoints.md](../../docs/agents-md-refs/backend-endpoints.md).
- Before adding or changing an entity, a repository, a query, a migration, a guard clause or the Postgres version, read [backend-data.md](../../docs/agents-md-refs/backend-data.md).

## Docker

Build from the repo root: `docker build -f apps/business-backend/Dockerfile -t elysion-business-backend .`. Multi-stage `dotnet/sdk` build → `dotnet/aspnet` runtime. `.dockerignore` excludes `bin/`/`obj/` — without it, a locally-built `obj/` gets copied in and breaks `dotnet publish --no-restore` inside the container.

## Verifying changes

`dotnet build`, then actually run it and hit `/health` (and any new endpoint) with `curl`. For anything touching the DbContext/entities, apply the migration against the real docker-compose Postgres and check the resulting schema (`psql -U elysion -d elysion -c '\dt'`), not just that the migration file was generated. For Dockerfile changes, do a real `docker build` + `docker run` on the compose network.
