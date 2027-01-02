using System.Net;
using System.Net.Http.Json;
using System.Text;

using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Elements;

using Shouldly;

namespace Elysion.BusinessBackend.Tests.Boards;

/// <summary><c>POST /boards</c> with a template and a room (#1386): how the results of the service are answered.</summary>
public class CreateBoardApiTests
{
    private static readonly Guid TemplateId = BuiltInTemplates.In(null)[0].Id;

    private SqliteDatabase _database = null!;
    private ApiFactory _factory = null!;
    private HttpClient _client = null!;

    [SetUp]
    public void SetUp()
    {
        _database = new SqliteDatabase();
        _factory = new ApiFactory { Sqlite = _database };
        _client = _factory.CreateAuthenticatedClient();
    }

    [TearDown]
    public void TearDown()
    {
        _client.Dispose();
        _factory.Dispose();
        _database.Dispose();
    }

    private Task<HttpResponseMessage> Create(Guid? templateId = null, Guid? roomId = null, string? language = null) =>
        _client.PostAsJsonAsync("/boards", new CreateBoardRequest("Retro", templateId, language, roomId));

    [Test]
    public async Task Makes_the_board_in_the_room()
    {
        var room = await (await _client.PostAsJsonAsync("/rooms", new RoomNameRequest("Team"))).Content
            .ReadFromJsonAsync<RoomDto>();

        var response = await Create(TemplateId, room!.Id, "de");

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var board = (await response.Content.ReadFromJsonAsync<BoardDto>())!;
        board.RoomId.ShouldBe(room.Id);
        response.Headers.Location!.AbsolutePath.ShouldBe($"/boards/{board.Id}");
        _factory.RealtimeElements.Asked.ShouldHaveSingleItem().BoardId.ShouldBe(board.Id);
    }

    [Test]
    public async Task Answers_404_422_and_503_with_a_problem_and_leaves_no_board()
    {
        (await Create(Guid.CreateVersion7())).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await Create(roomId: Guid.CreateVersion7())).StatusCode.ShouldBe(HttpStatusCode.NotFound);

        _factory.RealtimeElements.Answer = new(RealtimeElementWriteStatus.Invalid, Detail: "elements[0].x is wrong.");
        var unusable = await Create(TemplateId);
        unusable.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await unusable.Content.ReadAsStringAsync()).ShouldContain("elements[0].x is wrong.");

        _factory.RealtimeElements.Answer = new(RealtimeElementWriteStatus.Unavailable);
        (await Create(TemplateId)).StatusCode.ShouldBe(HttpStatusCode.ServiceUnavailable);

        (await _client.GetFromJsonAsync<BoardDto[]>("/boards")).ShouldBeEmpty();
    }

    [TestCase("""{"name":"Retro","language":"fr"}""")]
    [TestCase("""{"name":"Retro","templateId":"nope"}""")]
    public async Task A_malformed_field_is_400(string json)
    {
        var response = await _client.PostAsync("/boards", new StringContent(json, Encoding.UTF8, "application/json"));

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }
}
