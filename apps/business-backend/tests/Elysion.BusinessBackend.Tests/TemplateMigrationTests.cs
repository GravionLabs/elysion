using DotNet.Testcontainers.Builders;

using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Migrations;

using Shouldly;

using Testcontainers.PostgreSql;

namespace Elysion.BusinessBackend.Tests;

/// <summary>
/// The migration that ends the seed of the built-in templates (#1365), on a real Postgres in a container: migrations run on
/// no other provider. Without Docker the test is skipped, except in CI, where it must run.
/// </summary>
public class TemplateMigrationTests
{
    private const string Before = "20270101082105_AddVotingElementIds";

    private static readonly CancellationToken None = CancellationToken.None;

    [Test]
    public async Task The_built_in_rows_outlive_the_update_and_the_way_back_and_no_template_is_listed_twice()
    {
        await using var postgres = await StartPostgresAsync();
        await using var db = NewContext(postgres.GetConnectionString());
        var migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(Before);
        var seeded = await BuiltInRowsAsync(db);
        seeded.Count.ShouldBe(4);

        await migrator.MigrateAsync(); // to the latest: the entities below need its columns

        (await BuiltInRowsAsync(db)).ShouldBe(seeded);
        var user = new User
        {
            Id = Guid.CreateVersion7(),
            Subject = "kc-sub-1",
            DisplayName = "Ada",
            CreatedAt = DateTimeOffset.UnixEpoch,
        };
        db.Users.Add(user);
        var own = Template.Create(Guid.CreateVersion7(),
            "Planning",
            "",
            """{"type":"excalidraw","elements":[]}""",
            false,
            DateTimeOffset.UnixEpoch,
            user.Id);
        db.Templates.Add(own);
        await db.SaveChangesAsync();
        var templates = new TemplateRepository(db);
        (await templates.ListVisibleToAsync(user.Id, null, None)).Select(t => t.Name)
            .ShouldBe(["Brainstorming", "Kanban", "Retrospective", "Welcome to Elysion", "Planning"]);
        (await templates.OwnedUsageAsync(user.Id, None)).ShouldBe((1, own.Scene.Length));

        await migrator.MigrateAsync(Before);

        (await BuiltInRowsAsync(db)).ShouldBe(seeded);
    }

    /// <summary>Seed data that comes back into the model without a migration shows here; it needs no database.</summary>
    [Test]
    public void The_model_holds_no_seed_data_and_matches_its_snapshot()
    {
        using var db = NewContext("Host=unused");

        db.GetService<IDesignTimeModel>().Model.GetEntityTypes().SelectMany(e => e.GetSeedData()).ShouldBeEmpty();
        db.Database.HasPendingModelChanges().ShouldBeFalse();
    }

    private static ElysionDbContext NewContext(string connectionString) =>
        new(new DbContextOptionsBuilder<ElysionDbContext>().UseNpgsql(connectionString).Options);

    private static Task<List<(Guid Id, string Name, string Scene)>> BuiltInRowsAsync(ElysionDbContext db) =>
        db.Templates.AsNoTracking()
            .Where(t => t.IsBuiltIn)
            .OrderBy(t => t.Id)
            .Select(t => new ValueTuple<Guid, string, string>(t.Id, t.Name, t.Scene))
            .ToListAsync();

    private static async Task<PostgreSqlContainer> StartPostgresAsync()
    {
        try
        {
            // The image of docker-compose.yml.
            var container = new PostgreSqlBuilder("postgres:18-alpine").Build();
            await container.StartAsync();
            return container;
        }
        catch (DockerUnavailableException) when (Environment.GetEnvironmentVariable("CI") is null)
        {
            Assert.Ignore("Docker is not running: the migrations are not tested.");
            throw;
        }
    }
}
