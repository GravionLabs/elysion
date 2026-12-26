using System.Data.Common;
using System.Net.Http.Json;
using System.Security.Claims;

using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Entities;

using Microsoft.EntityFrameworkCore.Diagnostics;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary><c>GET /rooms</c> on a relational database: the commands it sends do not grow with the rooms.</summary>
public class RoomListQueryTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 5, 12, 0, 0, TimeSpan.Zero);

    [Test]
    public async Task Lists_several_rooms_with_the_same_number_of_queries_as_one()
    {
        using var database = new SqliteDatabase();
        var counter = new ReadCounter();
        database.Interceptors.Add(counter);
        await using var factory = new ApiFactory { Sqlite = database };
        using var client = factory.CreateAuthenticatedClient("ada",
            [new Claim("sub", "ada"), new Claim("email", "ada@example.com"), new Claim("preferred_username", "ada")]);
        // The first request provisions the user.
        (await client.GetFromJsonAsync<RoomDto[]>("/rooms"))!.ShouldBeEmpty();
        Guid ada;
        var bea = User.Create(Guid.CreateVersion7(), "bea", "bea", null, Now);
        var group = Group.Create(Guid.CreateVersion7(), "Team", Now);
        var first = Room.Create(Guid.CreateVersion7(), "A", Now, bea.Id);
        await using (var db = database.NewContext())
        {
            ada = db.Users.Single(u => u.Subject == "ada").Id;
            db.AddRange(bea,
                group,
                GroupMembership.Create(group.Id, ada, Now),
                first,
                RoomMembership.Create(first.Id, ada, BoardRole.Editor, Now));
            await db.SaveChangesAsync();
        }

        var before = counter.Reads;
        (await client.GetFromJsonAsync<RoomDto[]>("/rooms"))!.Length.ShouldBe(1);
        var forOne = counter.Reads - before;

        var direct = Room.Create(Guid.CreateVersion7(), "B", Now, bea.Id);
        var viaGroup = Room.Create(Guid.CreateVersion7(), "C", Now, bea.Id);
        var owned = Room.Create(Guid.CreateVersion7(), "D", Now, ada);
        var otherViaGroup = Room.Create(Guid.CreateVersion7(), "E", Now, bea.Id);
        await using (var db = database.NewContext())
        {
            db.AddRange(direct,
                viaGroup,
                owned,
                otherViaGroup,
                RoomMembership.Create(direct.Id, ada, BoardRole.Viewer, Now),
                RoomGroupMembership.Create(viaGroup.Id, group.Id, BoardRole.Editor, Now),
                RoomGroupMembership.Create(otherViaGroup.Id, group.Id, BoardRole.Viewer, Now));
            await db.SaveChangesAsync();
        }

        before = counter.Reads;
        var rooms = await client.GetFromJsonAsync<RoomDto[]>("/rooms");
        var forFive = counter.Reads - before;

        rooms!.Select(r => (r.Name, r.Role))
            .ShouldBe([("A", "Editor"), ("B", "Viewer"), ("C", "Editor"), ("D", "Owner"), ("E", "Viewer")]);
        forOne.ShouldBeGreaterThan(0);
        forFive.ShouldBe(forOne);
    }

    private sealed class ReadCounter : DbCommandInterceptor
    {
        private int _reads;

        public int Reads => _reads;

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default)
        {
            Interlocked.Increment(ref _reads);
            return ValueTask.FromResult(result);
        }
    }
}
