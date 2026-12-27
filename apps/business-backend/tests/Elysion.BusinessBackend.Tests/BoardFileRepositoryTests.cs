using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

public class BoardFileRepositoryTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 27, 12, 0, 0, TimeSpan.Zero);
    private static readonly Guid BoardId = Guid.CreateVersion7();
    private SqliteDatabase _database = null!;

    [SetUp]
    public async Task SetUp()
    {
        _database = new SqliteDatabase();
        await using var db = _database.NewContext();
        db.Add(Board.Create(BoardId, "Images", Now));
        await db.SaveChangesAsync();
    }

    [TearDown]
    public void TearDown() => _database.Dispose();

    private async Task ReportAsync(long version, string[] used, params string[] stored)
    {
        await using var db = _database.NewContext();
        await new BoardFileRepository(db).ApplyReportAsync(BoardId,
            version,
            used,
            stored,
            Now,
            CancellationToken.None);
    }

    private async Task<int?> CountUsedAsync()
    {
        await using var db = _database.NewContext();
        return await new BoardFileRepository(db).CountUsedAsync(BoardId, CancellationToken.None);
    }

    [Test]
    public async Task Without_a_report_there_is_no_count_of_used_files()
    {
        await using (var db = _database.NewContext())
        {
            await new BoardFileRepository(db).MarkUsedAsync(BoardId, "file-aaaa", CancellationToken.None);
        }

        (await CountUsedAsync()).ShouldBeNull();
    }

    [Test]
    public async Task A_report_counts_the_named_files_and_ignores_names_that_are_not_stored()
    {
        await ReportAsync(1, ["file-aaaa", "not-stored"], "file-aaaa", "file-bbbb");

        (await CountUsedAsync()).ShouldBe(1);
    }

    [Test]
    public async Task A_report_that_loses_against_a_newer_one_at_the_commit_changes_nothing()
    {
        await ReportAsync(1, ["file-aaaa"], "file-aaaa");
        _database.Interceptors.Add(new BeforeFirstSave(() => ReportAsync(3, ["file-aaaa"])));

        await ReportAsync(2, []);

        (await CountUsedAsync()).ShouldBe(1);
    }

    [Test]
    public async Task A_report_that_loses_against_an_older_one_at_the_commit_is_applied_after_it()
    {
        await ReportAsync(1, ["file-aaaa"], "file-aaaa");
        _database.Interceptors.Add(new BeforeFirstSave(() => ReportAsync(2, ["file-aaaa"])));

        await ReportAsync(3, []);

        (await CountUsedAsync()).ShouldBe(0);
    }

    [Test]
    public async Task A_report_and_its_version_are_stored_together_or_not_at_all()
    {
        await ReportAsync(1, ["file-aaaa"], "file-aaaa");
        _database.Interceptors.Add(new BeforeFirstSave(() => throw new InvalidOperationException("no commit")));

        await Should.ThrowAsync<InvalidOperationException>(() => ReportAsync(2, []));

        (await CountUsedAsync()).ShouldBe(1);
        await using var db = _database.NewContext();
        (await db.BoardFileReports.SingleAsync()).Version.ShouldBe(1);
    }

    [Test]
    public async Task A_file_marked_used_between_the_check_and_the_delete_keeps_its_row()
    {
        await ReportAsync(1, [], "file-aaaa");
        await using (var db = _database.NewContext())
        {
            (await db.BoardFileReports.SingleAsync()).ListedFileIds = [];
            db.Add(new BoardDocument { BoardId = BoardId.ToString(), State = [1], Version = 1 });
            await db.SaveChangesAsync();
        }

        _database.Interceptors.Add(new BeforeFirstSave(async () =>
        {
            await using var other = _database.NewContext();
            await new BoardFileRepository(other).MarkUsedIfPresentAsync(BoardId, "file-aaaa", CancellationToken.None);
        }));
        await using var removing = _database.NewContext();

        var removed = await new BoardFileRepository(removing).RemoveExpiredAsync(BoardId,
            "file-aaaa",
            Now,
            CancellationToken.None);

        removed.ShouldBeFalse();
        (await CountUsedAsync()).ShouldBe(1);
    }

    /// <summary>Runs once, between the reads of a save and its commit.</summary>
    private sealed class BeforeFirstSave(Func<Task> action) : SaveChangesInterceptor
    {
        private Func<Task>? _action = action;

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            var once = Interlocked.Exchange(ref _action, null);
            if (once is not null)
            {
                await once();
            }

            return result;
        }
    }
}
