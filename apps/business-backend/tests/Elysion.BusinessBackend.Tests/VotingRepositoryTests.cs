using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;

using Microsoft.EntityFrameworkCore;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>What only a relational database enforces for votings: the cascade with the board and one open voting per board (#732).</summary>
public class VotingRepositoryTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 11, 12, 0, 0, TimeSpan.Zero);

    private SqliteDatabase _database = null!;
    private readonly User _ada = User.Create(Guid.CreateVersion7(), "ada", "Ada", null, Now);
    private readonly Board _board = Board.Create(Guid.CreateVersion7(), "Board", Now);

    [SetUp]
    public async Task SetUp()
    {
        _database = new SqliteDatabase();
        await using var db = _database.NewContext();
        db.AddRange(_ada, _board);
        await db.SaveChangesAsync();
    }

    [TearDown]
    public void TearDown() => _database.Dispose();

    private VotingSession NewSession(VotingStatus status = VotingStatus.Open) => new()
    {
        Id = Guid.CreateVersion7(),
        BoardId = _board.Id,
        Name = "Voting",
        VotesPerPerson = 3,
        Status = status,
        StartedBySubject = "ada",
        StartedByName = "Ada",
        StartedAt = Now,
    };

    [Test]
    public async Task Deleting_the_board_deletes_its_votings_and_votes()
    {
        var session = NewSession();
        await using (var db = _database.NewContext())
        {
            db.VotingSessions.Add(session);
            db.Votes.Add(new Vote
            {
                Id = Guid.CreateVersion7(),
                VotingSessionId = session.Id,
                UserId = _ada.Id,
                ElementId = "e1",
                CreatedAt = Now,
            });
            await db.SaveChangesAsync();
        }

        await using (var db = _database.NewContext())
        {
            db.Boards.Remove(await db.Boards.SingleAsync(b => b.Id == _board.Id));
            await db.SaveChangesAsync();
        }

        await using var check = _database.NewContext();
        (await check.VotingSessions.CountAsync()).ShouldBe(0);
        (await check.Votes.CountAsync()).ShouldBe(0);
    }

    [Test]
    public async Task The_database_lets_only_one_voting_be_open_per_board_but_any_number_be_closed()
    {
        await using var db = _database.NewContext();
        db.VotingSessions.AddRange(NewSession(VotingStatus.Closed), NewSession(VotingStatus.Closed), NewSession());
        await db.SaveChangesAsync();

        db.VotingSessions.Add(NewSession());

        await Should.ThrowAsync<DbUpdateException>(() => db.SaveChangesAsync());
    }

    [TestCase(VotingStatus.Open)]
    [TestCase(VotingStatus.Closed)]
    public async Task A_voting_from_before_the_element_ids_reads_as_not_limited(VotingStatus status)
    {
        await using (var db = _database.NewContext())
        {
            db.VotingSessions.Add(NewSession(status));
            await db.SaveChangesAsync();
            // What the migration leaves in the rows it finds.
            await db.Database.ExecuteSqlAsync($"UPDATE \"VotingSessions\" SET \"ElementIds\" = NULL");
        }

        await using var read = _database.NewContext();
        var current = await new VotingRepository(read).GetCurrentAsync(_board.Id, CancellationToken.None);

        current!.ElementIds.ShouldBeNull();
    }

    [Test]
    public async Task The_element_ids_of_a_voting_are_read_in_the_order_they_were_saved()
    {
        var session = NewSession();
        session.ElementIds = ["b", "c", "a"];
        await using (var db = _database.NewContext())
        {
            db.VotingSessions.Add(session);
            await db.SaveChangesAsync();
        }

        await using var read = _database.NewContext();
        (await new VotingRepository(read).GetCurrentAsync(_board.Id, CancellationToken.None))!.ElementIds
            .ShouldBe(["b", "c", "a"]);
    }

    [Test]
    public async Task The_current_voting_is_the_open_one_else_the_one_closed_last()
    {
        var older = NewSession(VotingStatus.Closed);
        older.ClosedAt = Now.AddMinutes(1);
        var newer = NewSession(VotingStatus.Closed);
        newer.ClosedAt = Now.AddMinutes(5);
        await using (var db = _database.NewContext())
        {
            db.VotingSessions.AddRange(older, newer);
            await db.SaveChangesAsync();
        }

        await using var read = _database.NewContext();
        var repository = new VotingRepository(read);

        (await repository.GetCurrentAsync(_board.Id, CancellationToken.None))!.Id.ShouldBe(newer.Id);
        (await repository.GetCurrentAsync(Guid.NewGuid(), CancellationToken.None)).ShouldBeNull();
    }

    private Vote NewVote(VotingSession session, string elementId) => new()
    {
        Id = Guid.CreateVersion7(),
        VotingSessionId = session.Id,
        UserId = _ada.Id,
        ElementId = elementId,
        CreatedAt = Now,
    };

    [Test]
    public async Task Without_an_open_voting_only_the_newest_closed_one_is_read_with_its_votes()
    {
        var older = NewSession(VotingStatus.Closed);
        older.ClosedAt = Now.AddMinutes(1);
        var newest = NewSession(VotingStatus.Closed);
        newest.ClosedAt = Now.AddMinutes(9);
        // Never got a closing time: its start stands in for it.
        var startedLater = NewSession(VotingStatus.Closed);
        startedLater.StartedAt = Now.AddMinutes(5);
        await using (var db = _database.NewContext())
        {
            db.VotingSessions.AddRange(newest, older, startedLater);
            foreach (var session in new[] { older, newest, startedLater })
                db.Votes.AddRange(NewVote(session, "e1"), NewVote(session, "e2"));
            await db.SaveChangesAsync();
        }

        var queries = new QueryRecorder();
        _database.Interceptors.Add(queries);
        await using var read = _database.NewContext();

        var current = await new VotingRepository(read).GetCurrentAsync(_board.Id, CancellationToken.None);

        current!.Id.ShouldBe(newest.Id);
        current.Votes.Select(v => v.ElementId).ShouldBe(["e1", "e2"], ignoreOrder: true);
        current.Votes.ShouldAllBe(v => v.User!.Id == _ada.Id);
        // The look for an open voting finds nothing; the second query returns the two votes of one voting, not all six.
        queries.Commands.Count.ShouldBe(2);
        queries.Reads[1].ShouldBeLessThanOrEqualTo(3);

        // An open voting wins over every closed one, with its own votes, and then nothing else is queried.
        var open = NewSession();
        await using (var db = _database.NewContext())
        {
            db.VotingSessions.Add(open);
            db.Votes.Add(NewVote(open, "e3"));
            await db.SaveChangesAsync();
        }

        queries.Commands.Clear();
        current = await new VotingRepository(read).GetCurrentAsync(_board.Id, CancellationToken.None);

        current!.Id.ShouldBe(open.Id);
        current.Votes.ShouldHaveSingleItem().ElementId.ShouldBe("e3");
        queries.Commands.Count.ShouldBe(1);
    }

    [Test]
    public async Task A_voting_without_a_closing_time_counts_from_its_start_and_equal_times_are_settled_by_the_id()
    {
        var closed = NewSession(VotingStatus.Closed);
        closed.ClosedAt = Now.AddMinutes(1);
        var first = NewSession(VotingStatus.Closed);
        first.StartedAt = Now.AddMinutes(5);
        var second = NewSession(VotingStatus.Closed);
        second.ClosedAt = Now.AddMinutes(5);
        first.Id = new Guid("00000000-0000-0000-0000-000000000001");
        second.Id = new Guid("00000000-0000-0000-0000-000000000002");
        await using (var db = _database.NewContext())
        {
            db.VotingSessions.AddRange(closed, second, first);
            await db.SaveChangesAsync();
        }

        var queries = new QueryRecorder();
        _database.Interceptors.Add(queries);
        await using var read = _database.NewContext();
        var repository = new VotingRepository(read);

        (await repository.GetCurrentAsync(_board.Id, CancellationToken.None))!.Id.ShouldBe(second.Id);
        queries.Commands[1].ShouldContain("LIMIT 1");

        await using (var db = _database.NewContext())
        {
            db.VotingSessions.Remove(second);
            await db.SaveChangesAsync();
        }

        (await repository.GetCurrentAsync(_board.Id, CancellationToken.None))!.Id.ShouldBe(first.Id);
    }
}
