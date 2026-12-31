# apps/business-backend: entities, repositories, migrations

The behavior is in [the business backend spec](../specs/business-backend.md).

- **Entities and migrations:** after changing an entity or adding a `DbSet<T>`, generate a migration, don't hand-write SQL. Postgres must be running (`pnpm dev:infra` from the repo root), and `dotnet-ef` is a local tool (`dotnet-tools.json`), not a global install. In `apps/business-backend`:

  ```sh
  dotnet tool run dotnet-ef migrations add <Name> \
    --project src/Elysion.BusinessBackend.Api --startup-project src/Elysion.BusinessBackend.Api \
    --output-dir Data/Migrations
  dotnet tool run dotnet-ef database update \
    --project src/Elysion.BusinessBackend.Api --startup-project src/Elysion.BusinessBackend.Api
  ```

- **Repositories** ([ADR 0015](../adr/0015-business-backend-repositories.md)): endpoints and services take `IBoardRepository`, `IBoardDocumentRepository` and `IUnitOfWork` (`Data/Repositories/`, registered in `Program.cs`); besides the repositories and the migrations only `AuditLog` and `ReadinessCheck` use the context. A repository method is named for what it is for (`ListNewestFirstAsync`, `FindForUpdateAsync`), returns lists, entities or results and **never `IQueryable`**. Reads return untracked copies, `FindForUpdateAsync` returns a tracked entity; `Add` and `Remove` only stage, `IUnitOfWork.SaveChangesAsync` commits, so one request that changes two aggregates (duplicate, delete a board) is one transaction. The exception is the versioned document save: `IBoardDocumentRepository.SaveAsync` commits itself and answers `Saved`, `NotFound` or `Conflict` (ADR 0011); `IBoardUserStateRepository`'s and `IBoardFileRepository`'s writes commit themselves too, to recover from a concurrent writer. A new query is a new method on the aggregate's interface plus a test in `*RepositoryTests` (`SqliteDatabase`: a relational provider that enforces constraints).
- **Guard clauses** (`Ardalis.GuardClauses`, `Guard.Against…`) protect code from its callers inside the service: an entity's invariants live in its static factory (`Board.Create`, `User.Create`, `BoardMembership.Create`), and repositories and services guard their arguments. A violated guard throws (`ArgumentException` and subclasses) and means a bug, so it would be a `500`. User input is validated, not guarded ([backend-endpoints.md](backend-endpoints.md)).

## Postgres 18 volume mount

`docker-compose.yml` mounts the postgres volume at `/var/lib/postgresql` (not `.../data`) — the `postgres:18-alpine` image's expected layout changed from earlier majors. If you bump the Postgres major version again, check the image's startup logs for a similar warning before assuming the old mount path still works.
