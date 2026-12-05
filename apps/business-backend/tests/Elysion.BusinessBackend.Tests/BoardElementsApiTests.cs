using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Elements;
using Elysion.BusinessBackend.Api.Entities;

using Microsoft.Extensions.DependencyInjection;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>Writing the elements of a board for the public API (#961): editors and owners, through the realtime service.</summary>
public class BoardElementsApiTests
{
    private static readonly DateTimeOffset Start = new(2026, 12, 5, 12, 0, 0, TimeSpan.Zero);

    private ApiFactory _factory = null!;
    private Board _board = null!;
    private readonly Dictionary<string, User> _users = [];

    [SetUp]
    public async Task SetUp()
    {
        _factory = new ApiFactory();
        foreach (var name in new[] { "owner", "editor", "viewer", "stranger" })
        {
            _users[name] = User.Create(Guid.CreateVersion7(), name, name, $"{name}@example.com", Start);
        }

        _board = Board.Create(Guid.CreateVersion7(), "Retro", Start, _users["owner"].Id);
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ElysionDbContext>();
        db.AddRange(_users.Values);
        db.AddRange(_board,
            BoardMembership.Create(_board.Id, _users["owner"].Id, BoardRole.Owner, Start),
            BoardMembership.Create(_board.Id, _users["editor"].Id, BoardRole.Editor, Start),
            BoardMembership.Create(_board.Id, _users["viewer"].Id, BoardRole.Viewer, Start));
        await db.SaveChangesAsync();
    }

    [TearDown]
    public void TearDown() => _factory.Dispose();

    private HttpClient As(string name) =>
        _factory.CreateAuthenticatedClient(name,
        [
            new System.Security.Claims.Claim("sub", name), new("email", $"{name}@example.com"),
            new("preferred_username", name)
        ]);

    private Task<HttpResponseMessage> Send(string who, HttpMethod method, string json, Guid? board = null) =>
        As(who)
            .SendAsync(new HttpRequestMessage(method, $"/boards/{board ?? _board.Id}/elements")
            {
                Content = new StringContent(json, Encoding.UTF8, "application/json"),
            });

    private const string Elements = """{"elements":[{"id":"a","type":"rectangle","x":10}]}""";

    [Test]
    public async Task Put_replaces_and_patch_merges_through_the_realtime_service()
    {
        _factory.RealtimeElements.Answer = new(RealtimeElementWriteStatus.Written, 1, 2);

        var put = await Send("editor", HttpMethod.Put, Elements);
        var patch = await Send("owner", HttpMethod.Patch, Elements);

        put.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await put.Content.ReadFromJsonAsync<WriteElementsResponse>()).ShouldBe(new WriteElementsResponse(1, 2));
        patch.StatusCode.ShouldBe(HttpStatusCode.OK);
        _factory.RealtimeElements.Asked.Select(a => (a.BoardId, a.Mode))
            .ShouldBe([(_board.Id, ElementWriteMode.Replace), (_board.Id, ElementWriteMode.Merge)]);
        JsonDocument.Parse(_factory.RealtimeElements.Asked[0].Elements)
            .RootElement[0]
            .GetProperty("x")
            .GetInt32()
            .ShouldBe(10);
    }

    [Test]
    public async Task A_viewer_is_refused_and_a_stranger_does_not_see_the_board()
    {
        (await Send("viewer", HttpMethod.Put, Elements)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await Send("viewer", HttpMethod.Patch, Elements)).StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await Send("stranger", HttpMethod.Patch, Elements)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await Send("owner", HttpMethod.Patch, Elements, Guid.CreateVersion7())).StatusCode
            .ShouldBe(HttpStatusCode.NotFound);

        _factory.RealtimeElements.Asked.ShouldBeEmpty();
    }

    [TestCase("[]")]
    [TestCase("{}")]
    [TestCase("""{"elements":{}}""")]
    public async Task A_body_without_a_list_of_elements_is_400(string json)
    {
        (await Send("editor", HttpMethod.Patch, json)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        _factory.RealtimeElements.Asked.ShouldBeEmpty();
    }

    [Test]
    public async Task What_the_realtime_service_refuses_is_400_or_422_with_its_reason_and_a_failure_is_503()
    {
        _factory.RealtimeElements.Answer =
            new(RealtimeElementWriteStatus.Invalid, Detail: "elements[0].x must be a number.");
        var invalid = await Send("editor", HttpMethod.Patch, Elements);
        invalid.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await invalid.Content.ReadAsStringAsync()).ShouldContain("elements[0].x must be a number.");

        _factory.RealtimeElements.Answer = new(RealtimeElementWriteStatus.OverLimit,
            Detail: "A board holds at most 20000 elements.");
        var over = await Send("editor", HttpMethod.Patch, Elements);
        over.StatusCode.ShouldBe(HttpStatusCode.UnprocessableEntity);
        (await over.Content.ReadAsStringAsync()).ShouldContain("at most 20000 elements");

        _factory.RealtimeElements.Answer = new(RealtimeElementWriteStatus.Unavailable);
        (await Send("editor", HttpMethod.Patch, Elements)).StatusCode.ShouldBe(HttpStatusCode.ServiceUnavailable);
    }

    [Test]
    public async Task Another_media_type_is_415()
    {
        var response = await As("editor")
            .PatchAsync($"/boards/{_board.Id}/elements",
                new StringContent(Elements, Encoding.UTF8, "text/plain"));

        response.StatusCode.ShouldBe(HttpStatusCode.UnsupportedMediaType);
    }
}
