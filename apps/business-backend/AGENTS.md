# apps/business-backend

- After changing an entity or adding a `DbSet<T>`, generate a migration (`dotnet tool run dotnet-ef migrations add <Name>`, into `Data/Migrations`); never write one by hand.
- Endpoints and services take repositories, never `ElysionDbContext`; a repository never returns `IQueryable`.
- A board endpoint with `{id}` in its route declares `.RequireAuthorization(BoardPolicies.Read|Write|Administer)` and checks no role itself.
- Whatever gives, changes or takes away access calls `IAuditLog.Record(...)` before `SaveChangesAsync`.
- Use the injected `TimeProvider`, not `DateTimeOffset.UtcNow`.
- A changed route or status code of an endpoint the BFF calls is changed in `apps/bff/test/fake-business-backend.ts` too.
- Check: run it (`dotnet run --project src/Elysion.BusinessBackend.Api`, Postgres from `pnpm dev:infra`) and call `/health` and the changed endpoint with `curl`. After a change of an entity, apply the migration to that Postgres and look at the schema.
