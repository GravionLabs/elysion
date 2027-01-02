using System.Net;
using System.Net.Http.Json;

using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Endpoints;
using Elysion.BusinessBackend.Api.Entities;

using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using NSubstitute;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

public class BoardsApiTests
{
    private ApiFactory _factory = null!;
    private HttpClient _client = null!;

    [SetUp]
    public void SetUp()
    {
        _factory = new ApiFactory();
        _client = _factory.CreateAuthenticatedClient();
    }

    [TearDown]
    public void TearDown()
    {
        _client.Dispose();
        _factory.Dispose();
    }

    private async Task<BoardDto> CreateAsync(string name)
    {
        var response = await _client.PostAsJsonAsync("/boards", new CreateBoardRequest(name));
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<BoardDto>())!;
    }

    [Test]
    public async Task Create_returns_201_with_location_and_the_board()
    {
        var response = await _client.PostAsJsonAsync("/boards", new CreateBoardRequest("Sprint planning"));

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var board = (await response.Content.ReadFromJsonAsync<BoardDto>())!;
        board.Name.ShouldBe("Sprint planning");
        board.Id.ShouldNotBe(Guid.Empty);
        response.Headers.Location!.AbsolutePath.ShouldBe($"/boards/{board.Id}");
    }

    [Test]
    public async Task Create_trims_the_name()
    {
        var board = await CreateAsync("  Retro  ");

        board.Name.ShouldBe("Retro");
    }

    [TestCase(null)]
    [TestCase("")]
    [TestCase("   ")]
    public async Task Create_rejects_a_missing_or_blank_name_with_problem_details(string? name)
    {
        var response = await _client.PostAsJsonAsync("/boards", new CreateBoardRequest(name));

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var problem = (await response.Content.ReadFromJsonAsync<ValidationProblemDetails>())!;
        problem.Errors.ShouldContainKey("name");
    }

    [Test]
    public async Task Create_accepts_a_name_of_exactly_the_maximum_length_and_rejects_one_more()
    {
        var longest = new string('x', BoardEndpoints.MaxNameLength);

        (await CreateAsync(longest)).Name.ShouldBe(longest);

        var tooLong = await _client.PostAsJsonAsync("/boards", new CreateBoardRequest(longest + "x"));
        tooLong.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Test]
    public async Task Create_without_a_json_body_is_rejected()
    {
        var response = await _client.PostAsync("/boards", content: null);

        response.StatusCode.ShouldBe(HttpStatusCode.UnsupportedMediaType);
    }

    [Test]
    public async Task Get_returns_the_board_or_404()
    {
        var created = await CreateAsync("Roadmap");

        var found = await _client.GetAsync($"/boards/{created.Id}");
        found.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await found.Content.ReadFromJsonAsync<BoardDto>())!.ShouldBe(created);

        (await _client.GetAsync($"/boards/{Guid.NewGuid()}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Test]
    public async Task A_route_id_that_is_not_a_guid_is_404()
    {
        (await _client.GetAsync("/boards/not-a-guid")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Test]
    public async Task List_is_empty_at_first()
    {
        var boards = await _client.GetFromJsonAsync<List<BoardDto>>("/boards");

        boards.ShouldNotBeNull().ShouldBeEmpty();
    }

    [Test]
    public async Task List_returns_the_newest_board_first()
    {
        var time = Substitute.For<TimeProvider>();
        using var factory = new ApiFactory(time);
        using var client = factory.CreateAuthenticatedClient();

        foreach (var (name, at) in new[]
                 {
                     ("first", new DateTimeOffset(2026, 10, 1, 9, 0, 0, TimeSpan.Zero)),
                     ("second", new DateTimeOffset(2026, 10, 2, 9, 0, 0, TimeSpan.Zero)),
                     ("third", new DateTimeOffset(2026, 10, 3, 9, 0, 0, TimeSpan.Zero)),
                 })
        {
            time.GetUtcNow().Returns(at);
            (await client.PostAsJsonAsync("/boards", new CreateBoardRequest(name))).EnsureSuccessStatusCode();
        }

        var boards = (await client.GetFromJsonAsync<List<BoardDto>>("/boards"))!;

        boards.Select(b => b.Name).ShouldBe(["third", "second", "first"]);
        boards[0].CreatedAt.ShouldBe(new DateTimeOffset(2026, 10, 3, 9, 0, 0, TimeSpan.Zero));
    }

    [Test]
    public async Task Create_keeps_microsecond_precision_like_the_database_does()
    {
        var time = Substitute.For<TimeProvider>();
        // 7th fractional digit set: Postgres would cut it off on the next read.
        time.GetUtcNow().Returns(new DateTimeOffset(2026, 10, 1, 9, 0, 0, TimeSpan.Zero).AddTicks(1_234_567));
        using var factory = new ApiFactory(time);
        using var client = factory.CreateAuthenticatedClient();

        var response = await client.PostAsJsonAsync("/boards", new CreateBoardRequest("Precise"));
        var created = (await response.Content.ReadFromJsonAsync<BoardDto>())!;

        (created.CreatedAt.Ticks % 10).ShouldBe(0);
        created.CreatedAt.Ticks.ShouldBe(new DateTimeOffset(2026, 10, 1, 9, 0, 0, TimeSpan.Zero).AddTicks(1_234_560)
            .Ticks);
    }

    [Test]
    public async Task Rename_changes_the_name_and_keeps_id_and_creation_time()
    {
        var created = await CreateAsync("Old name");

        var response = await _client.PatchAsJsonAsync($"/boards/{created.Id}", new CreateBoardRequest(" New name "));

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var renamed = (await response.Content.ReadFromJsonAsync<BoardDto>())!;
        renamed.ShouldBe(created with { Name = "New name" });
        (await _client.GetFromJsonAsync<BoardDto>($"/boards/{created.Id}"))!.Name.ShouldBe("New name");
    }

    [Test]
    public async Task Rename_rejects_a_blank_name_and_leaves_the_board_alone()
    {
        var created = await CreateAsync("Keep me");

        var response = await _client.PatchAsJsonAsync($"/boards/{created.Id}", new CreateBoardRequest(" "));

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await _client.GetFromJsonAsync<BoardDto>($"/boards/{created.Id}"))!.Name.ShouldBe("Keep me");
    }

    [Test]
    public async Task Rename_of_an_unknown_board_is_404()
    {
        var response = await _client.PatchAsJsonAsync($"/boards/{Guid.NewGuid()}", new CreateBoardRequest("x"));

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Test]
    public async Task Delete_removes_the_board()
    {
        var created = await CreateAsync("Temporary");

        (await _client.DeleteAsync($"/boards/{created.Id}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await _client.GetAsync($"/boards/{created.Id}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await _client.GetFromJsonAsync<List<BoardDto>>("/boards"))!.ShouldBeEmpty();
    }

    [Test]
    public async Task Delete_of_an_unknown_board_is_404()
    {
        (await _client.DeleteAsync($"/boards/{Guid.NewGuid()}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Test]
    public async Task Rename_without_a_json_body_is_rejected()
    {
        var created = await CreateAsync("Keep me");

        var response = await _client.PatchAsync($"/boards/{created.Id}", content: null);

        response.StatusCode.ShouldBe(HttpStatusCode.UnsupportedMediaType);
    }

    [Test]
    public async Task Create_with_malformed_json_is_a_bad_request()
    {
        var content = new StringContent("{ not json", System.Text.Encoding.UTF8, "application/json");

        var response = await _client.PostAsync("/boards", content);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Test]
    public async Task Create_with_an_empty_json_body_is_rejected_like_a_missing_name()
    {
        var content = new StringContent("", System.Text.Encoding.UTF8, "application/json");

        var response = await _client.PostAsync("/boards", content);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }
}

/// <summary>A rename with the state the board must still have (#1084): checked where the write happens.</summary>
public class BoardRenamePreconditionTests
{
    private static readonly string[] RenamedOnly = ["board.renamed"];
    private SqliteDatabase _database = null!;
    private ApiFactory _factory = null!;
    private HttpClient _client = null!;
    private BoardDto _board = null!;

    [SetUp]
    public async Task SetUp()
    {
        // A relational database: the precondition is a conditional update in a transaction, which the in-memory provider lacks.
        _database = new SqliteDatabase(concurrent: true);
        _factory = new ApiFactory { Sqlite = _database };
        _client = _factory.CreateAuthenticatedClient();
        var created = await _client.PostAsJsonAsync("/boards", new CreateBoardRequest("Retro"));
        _board = (await created.Content.ReadFromJsonAsync<BoardDto>())!;
        (await _client.PostAsJsonAsync($"/boards/{_board.Id}/webhooks",
                new { url = "https://hooks.example.com/elysion", events = RenamedOnly }))
            .StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    [TearDown]
    public void TearDown()
    {
        _client.Dispose();
        _factory.Dispose();
        _database.Dispose();
    }

    private Task<HttpResponseMessage> RenameAsync(string name, string expectedName, Guid? expectedRoomId = null) =>
        _client.PatchAsJsonAsync($"/boards/{_board.Id}",
            new RenameBoardRequest(name, new ExpectedBoardState(expectedName, expectedRoomId)));

    private async Task<string> NameAsync() => (await _client.GetFromJsonAsync<BoardDto>($"/boards/{_board.Id}"))!.Name;

    private async Task<int> EventsAsync()
    {
        using var scope = _factory.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<ElysionDbContext>().WebhookDeliveries.CountAsync();
    }

    [Test]
    public async Task Of_two_renames_at_the_same_time_with_the_same_expected_state_one_wins_and_one_is_412()
    {
        var responses = await Task.WhenAll(RenameAsync("One", "Retro"), RenameAsync("Two", "Retro"));

        responses.Select(r => r.StatusCode)
            .ShouldBe([HttpStatusCode.OK, HttpStatusCode.PreconditionFailed],
                ignoreOrder: true);
        var winner = responses.Single(r => r.StatusCode == HttpStatusCode.OK);
        (await NameAsync()).ShouldBe((await winner.Content.ReadFromJsonAsync<BoardDto>())!.Name);
        (await EventsAsync()).ShouldBe(1);
    }

    [Test]
    public async Task A_board_moved_to_a_room_after_the_read_is_412_and_is_renamed_with_the_room_it_is_in()
    {
        var room = await (await _client.PostAsJsonAsync("/rooms", new RoomNameRequest("Team")))
            .Content.ReadFromJsonAsync<RoomDto>();
        (await _client.PutAsJsonAsync($"/boards/{_board.Id}/room", new MoveBoardRequest(room!.Id)))
            .EnsureSuccessStatusCode();

        var stale = await RenameAsync("Moved", "Retro");

        stale.StatusCode.ShouldBe(HttpStatusCode.PreconditionFailed);
        (await NameAsync()).ShouldBe("Retro");
        (await EventsAsync()).ShouldBe(0);
        (await RenameAsync("Moved", "Retro", room.Id)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await NameAsync()).ShouldBe("Moved");
        (await EventsAsync()).ShouldBe(1);
    }

    [Test]
    public async Task An_expected_rename_to_the_same_name_succeeds_without_an_event()
    {
        (await RenameAsync("Retro", "Retro")).StatusCode.ShouldBe(HttpStatusCode.OK);

        (await EventsAsync()).ShouldBe(0);
    }

    [Test]
    public async Task An_expected_rename_of_a_board_that_is_gone_is_404()
    {
        (await _client.DeleteAsync($"/boards/{_board.Id}")).EnsureSuccessStatusCode();

        (await RenameAsync("Late", "Retro")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }
}

/// <summary>Deleting a board while something else commits a change to it (#1232).</summary>
public class BoardDeleteRaceTests
{
    private static readonly string[] DeletedOnly = ["board.deleted"];
    private SqliteDatabase _database = null!;
    private ApiFactory _factory = null!;
    private HttpClient _client = null!;
    private BoardDto _board = null!;

    [SetUp]
    public async Task SetUp()
    {
        // A relational database: the in-memory provider of the other tests has no commit that can lose a race.
        _database = new SqliteDatabase(concurrent: true);
        _factory = new ApiFactory { Sqlite = _database };
        _client = _factory.CreateAuthenticatedClient();
        var created = await _client.PostAsJsonAsync("/boards", new CreateBoardRequest("Retro"));
        _board = (await created.Content.ReadFromJsonAsync<BoardDto>())!;
        (await _client.PostAsJsonAsync($"/boards/{_board.Id}/webhooks",
                new { url = "https://hooks.example.com/elysion", events = DeletedOnly }))
            .StatusCode.ShouldBe(HttpStatusCode.Created);
        await SaveDocumentAsync();
        await _factory.Files.PutAsync(FileKey,
            new MemoryStream([1, 2, 3]),
            "image/png",
            CancellationToken.None);
    }

    [TearDown]
    public void TearDown()
    {
        _client.Dispose();
        _factory.Dispose();
        _database.Dispose();
    }

    private string FileKey => $"boards/{_board.Id}/image";

    /// <summary>Saves the document based on its current version, as the realtime service does.</summary>
    private async Task SaveDocumentAsync()
    {
        await using var db = _database.NewContext();
        var documents = new BoardDocumentRepository(db);
        var id = _board.Id.ToString();
        var current = await documents.FindAsync(id, CancellationToken.None);
        var saved = await documents.SaveAsync(id,
            [1, 2, 3],
            current?.Version,
            DateTimeOffset.UtcNow,
            CancellationToken.None);
        saved.Status.ShouldBe(DocumentSaveStatus.Saved);
    }

    private Task<HttpResponseMessage> DeleteAsync() => _client.DeleteAsync($"/boards/{_board.Id}");

    private async Task ShouldBeDeletedOnceAsync()
    {
        await using var db = _database.NewContext();
        (await db.Boards.CountAsync()).ShouldBe(0);
        (await db.BoardDocuments.CountAsync()).ShouldBe(0);
        (await db.AuditEntries.CountAsync(e => e.Action == "board.deleted")).ShouldBe(1);
        (await db.WebhookDeliveries.CountAsync(d => d.EventType == "board.deleted")).ShouldBe(1);
        (await _factory.Files.ExistsAsync(FileKey, CancellationToken.None)).ShouldBeFalse();
    }

    [TestCase(1)]
    [TestCase(2)]
    public async Task A_delete_wins_over_saves_of_the_document_between_its_read_and_its_commit(int saves)
    {
        var race = new BeforeDeleteCommit<BoardDocument>(SaveDocumentAsync, saves);
        _database.Interceptors.Add(race);

        (await DeleteAsync()).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        race.Commits.ShouldBe(saves + 1);
        await ShouldBeDeletedOnceAsync();
    }

    [Test]
    public async Task A_save_that_arrives_after_a_delete_that_was_tried_again_is_404_and_stores_nothing()
    {
        _database.Interceptors.Add(new BeforeDeleteCommit<BoardDocument>(SaveDocumentAsync));
        (await DeleteAsync()).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        using var realtime = _factory.CreateInternalClient();
        using var request = new HttpRequestMessage(HttpMethod.Put, $"/internal/boards/{_board.Id}/document");
        request.Content = new ByteArrayContent([4]);
        request.Content.Headers.ContentType = new("application/octet-stream");
        request.Headers.TryAddWithoutValidation("If-Match", "\"2\"");
        var late = await realtime.SendAsync(request);

        late.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        await ShouldBeDeletedOnceAsync();
    }

    [Test]
    public async Task Of_two_deletes_at_the_same_moment_one_is_204_and_the_other_404()
    {
        HttpResponseMessage? winner = null;
        _database.Interceptors.Add(new BeforeDeleteCommit<Board>(async () => winner = await DeleteAsync()));

        var loser = await DeleteAsync();

        winner!.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        loser.StatusCode.ShouldBe(HttpStatusCode.NotFound);
        await ShouldBeDeletedOnceAsync();
    }

    [Test]
    public async Task After_three_failed_tries_the_error_is_passed_on_and_nothing_is_deleted()
    {
        var race = new BeforeDeleteCommit<BoardDocument>(SaveDocumentAsync, times: int.MaxValue);
        _database.Interceptors.Add(race);

        (await DeleteAsync()).StatusCode.ShouldBe(HttpStatusCode.InternalServerError);

        race.Commits.ShouldBe(3);
        await using var db = _database.NewContext();
        (await db.Boards.CountAsync()).ShouldBe(1);
        (await db.BoardDocuments.CountAsync()).ShouldBe(1);
        (await db.AuditEntries.CountAsync(e => e.Action == "board.deleted")).ShouldBe(0);
        (await db.WebhookDeliveries.CountAsync()).ShouldBe(0);
        (await _factory.Files.ExistsAsync(FileKey, CancellationToken.None)).ShouldBeTrue();
    }
}
