# apps/business-backend: entities, repositories, migrations

The behavior is in [the business backend spec](../specs/business-backend.md).

- **Entities** go in `Entities/`, the DbContext is `Data/ElysionDbContext.cs` — add a `DbSet<T>` there and generate a migration, don't hand-write SQL.
- **Repositories** ([ADR 0015](../adr/0015-business-backend-repositories.md)): endpoints and services never take `ElysionDbContext`; they take `IBoardRepository`, `IBoardDocumentRepository` and `IUnitOfWork` (`Data/Repositories/`, registered in `Program.cs`; the context is only used by the repositories and the migrations). A repository method is named for what it is for (`ListNewestFirstAsync`, `FindForUpdateAsync`), returns lists, entities or results and **never `IQueryable`**. Reads return untracked copies, `FindForUpdateAsync` returns a tracked entity; `Add` and `Remove` only stage, `IUnitOfWork.SaveChangesAsync` commits, so one request that changes two aggregates (duplicate, delete a board) is one transaction. The exception is the versioned document save: `IBoardDocumentRepository.SaveAsync` commits itself and answers `Saved`, `NotFound` or `Conflict` (ADR 0011). A new query is a new method on the aggregate's interface plus a test in `*RepositoryTests` (`SqliteDatabase`: a relational provider that enforces constraints). Revisit Ardalis.Specification under the conditions in the ADR.
- **Guard clauses** (`Ardalis.GuardClauses`, `Guard.Against…`) protect code from its callers inside the service: an entity's invariants live in its static factory (`Board.Create`, `User.Create`, `BoardMembership.Create`), and repositories and services guard their arguments. A violated guard throws (`ArgumentException` and subclasses) and means a bug, so it would be a `500`. User input is not guarded: it is validated in the handler (`400`).

## Postgres 18 volume mount

`docker-compose.yml` mounts the postgres volume at `/var/lib/postgresql` (not `.../data`) — the `postgres:18-alpine` image's expected layout changed from earlier majors. If you bump the Postgres major version again, check the image's startup logs for a similar warning before assuming the old mount path still works.
