using System.Net.Http.Json;

using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Entities;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>When the content of a board was last saved, in <c>GET /boards</c> and <c>GET /boards/{id}</c> (#1282).</summary>
public class BoardChangedTimeApiTests
{
    private static readonly DateTimeOffset Saved = new(2026, 10, 5, 12, 0, 0, TimeSpan.Zero);

    private static async Task<BoardDto> CreateBoardAsync(HttpClient client, string name)
    {
        var response = await client.PostAsJsonAsync("/boards", new CreateBoardRequest(name));
        return (await response.Content.ReadFromJsonAsync<BoardDto>())!;
    }

    private static async Task SaveContentAsync(SqliteDatabase database, Guid boardId, DateTimeOffset at)
    {
        await using var db = database.NewContext();
        db.Add(new BoardDocument { BoardId = boardId.ToString(), State = [1], Version = 1, UpdatedAt = at });
        await db.SaveChangesAsync();
    }

    [Test]
    public async Task The_list_and_the_board_carry_the_time_of_the_last_save_or_null()
    {
        using var database = new SqliteDatabase();
        await using var factory = new ApiFactory { Sqlite = database };
        using var client = factory.CreateAuthenticatedClient();
        var saved = await CreateBoardAsync(client, "Saved");
        var never = await CreateBoardAsync(client, "Never");
        await SaveContentAsync(database, saved.Id, Saved);

        var listed = (await client.GetFromJsonAsync<BoardDto[]>("/boards"))!;

        listed.Single(b => b.Id == saved.Id).ContentUpdatedAt.ShouldBe(Saved);
        listed.Single(b => b.Id == never.Id).ContentUpdatedAt.ShouldBeNull();
        (await client.GetFromJsonAsync<BoardDto>($"/boards/{saved.Id}"))!.ContentUpdatedAt.ShouldBe(Saved);
        (await client.GetFromJsonAsync<BoardDto>($"/boards/{never.Id}"))!.ContentUpdatedAt.ShouldBeNull();
    }

    [Test]
    public async Task The_list_reads_the_times_of_many_boards_with_one_query_that_leaves_the_content()
    {
        using var database = new SqliteDatabase();
        var queries = new QueryRecorder();
        database.Interceptors.Add(queries);
        await using var factory = new ApiFactory { Sqlite = database };
        using var client = factory.CreateAuthenticatedClient();
        for (var i = 0; i < 3; i++)
        {
            var board = await CreateBoardAsync(client, $"Board {i}");
            await SaveContentAsync(database, board.Id, Saved);
        }

        queries.Commands.Clear();
        (await client.GetFromJsonAsync<BoardDto[]>("/boards"))!.Length.ShouldBe(3);

        var documentQueries = queries.Commands.Where(sql => sql.Contains("\"BoardDocuments\"")).ToList();
        documentQueries.Count.ShouldBe(1);
        documentQueries[0].ShouldNotContain("\"State\"");
    }
}
