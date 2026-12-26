using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

public class BoardUserStateRepositoryTests
{
    private static readonly DateTimeOffset Earlier = new(2026, 1, 1, 12, 0, 0, TimeSpan.Zero);
    private static readonly TimeSpan Interval = BoardUserStateRepositoryDefaults.VisitInterval;

    private SqliteDatabase _database = null!;
    private Guid _board;
    private Guid _user;

    [SetUp]
    public async Task SetUp()
    {
        _database = new SqliteDatabase(concurrent: true);
        await using var db = _database.NewContext();
        var user = User.Create(Guid.NewGuid(), "kc-sub-1", "A", "a@example.com", Earlier);
        var board = Board.Create(Guid.NewGuid(), "Board", Earlier, user.Id);
        db.AddRange(user, board);
        await db.SaveChangesAsync();
        (_board, _user) = (board.Id, user.Id);
    }

    [TearDown]
    public void TearDown() => _database.Dispose();

    [Test]
    public async Task A_first_visit_that_lost_the_insert_updates_the_older_row_of_the_winner()
    {
        var later = Earlier + Interval;
        _database.Interceptors.Add(new BeforeFirstCommit(() => VisitAsync(Earlier)));

        (await VisitAsync(later)).ShouldBeTrue();

        await using var db = _database.NewContext();
        (await db.BoardVisits.SingleAsync()).LastOpenedAt.ShouldBe(later);
    }

    [Test]
    public async Task A_first_visit_that_lost_the_insert_leaves_a_fresh_row_of_the_winner()
    {
        _database.Interceptors.Add(new BeforeFirstCommit(() => VisitAsync(Earlier)));

        (await VisitAsync(Earlier + TimeSpan.FromSeconds(1))).ShouldBeFalse();

        await using var db = _database.NewContext();
        (await db.BoardVisits.SingleAsync()).LastOpenedAt.ShouldBe(Earlier);
    }

    [Test]
    public async Task An_insert_that_fails_for_another_reason_is_not_swallowed()
    {
        _board = Guid.NewGuid(); // no such board: the foreign key fails

        await Should.ThrowAsync<DbUpdateException>(() => VisitAsync(Earlier));
        await using var db = _database.NewContext();
        await Should.ThrowAsync<DbUpdateException>(() =>
            new BoardUserStateRepository(db).SetFavoriteAsync(_board, _user, true, Earlier, CancellationToken.None));
    }

    private async Task<bool> VisitAsync(DateTimeOffset now)
    {
        await using var db = _database.NewContext();
        return await new BoardUserStateRepository(db).RecordVisitAsync(_board,
            _user,
            now,
            Interval,
            CancellationToken.None);
    }

    /// <summary>Runs <paramref name="competitor"/> between the first look-up and the first commit: it wins the insert.</summary>
    private sealed class BeforeFirstCommit(Func<Task> competitor) : SaveChangesInterceptor
    {
        private int _ran;

        public override async ValueTask<InterceptionResult<int>> SavingChangesAsync(
            DbContextEventData eventData,
            InterceptionResult<int> result,
            CancellationToken cancellationToken = default)
        {
            if (Interlocked.Exchange(ref _ran, 1) == 0)
            {
                await competitor();
            }

            return result;
        }
    }
}
