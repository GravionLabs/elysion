using System.Net;
using System.Net.Http.Json;

using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Entities;

using Microsoft.Extensions.DependencyInjection;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>The internal access check the realtime service repeats while a socket is open (#772).</summary>
public class BoardAccessApiTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 10, 12, 0, 0, TimeSpan.Zero);

    private ApiFactory _factory = null!;
    private HttpClient _internal = null!;
    private Board _board = null!;

    [SetUp]
    public async Task SetUp()
    {
        _factory = new ApiFactory();
        _internal = _factory.CreateInternalClient();
        var owner = NewUser("owner");
        var editor = NewUser("editor");
        var stranger = NewUser("stranger");
        _board = Board.Create(Guid.CreateVersion7(), "Retro", Now, owner.Id);
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ElysionDbContext>();
        db.AddRange(owner,
            editor,
            stranger,
            _board,
            BoardMembership.Create(_board.Id, owner.Id, BoardRole.Owner, Now),
            BoardMembership.Create(_board.Id, editor.Id, BoardRole.Editor, Now));
        await db.SaveChangesAsync();
    }

    [TearDown]
    public void TearDown()
    {
        _internal.Dispose();
        _factory.Dispose();
    }

    private static User NewUser(string subject) => User.Create(Guid.CreateVersion7(), subject, subject, null, Now);

    private Task<HttpResponseMessage> AskAsync(string boardId, string sub) =>
        _internal.GetAsync($"/internal/boards/{boardId}/access?sub={Uri.EscapeDataString(sub)}");

    [TestCase("owner", "Owner")]
    [TestCase("editor", "Editor")]
    public async Task A_member_gets_the_role_the_board_gives_them_now(string sub, string role)
    {
        var response = await AskAsync(_board.Id.ToString(), sub);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await response.Content.ReadFromJsonAsync<MembershipDto>()).ShouldBe(new MembershipDto(_board.Id, role));
    }

    [Test]
    public async Task A_removed_member_and_a_lowered_role_show_at_once()
    {
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ElysionDbContext>();
            db.Remove(db.Set<BoardMembership>().Single(m => m.BoardId == _board.Id && m.Role == BoardRole.Editor));
            await db.SaveChangesAsync();
        }

        (await AskAsync(_board.Id.ToString(), "editor")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Test]
    public async Task Somebody_without_a_role_an_unknown_person_and_an_unknown_board_look_the_same()
    {
        (await AskAsync(_board.Id.ToString(), "stranger")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await AskAsync(_board.Id.ToString(), "nobody")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await AskAsync(Guid.NewGuid().ToString(), "owner")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await AskAsync("default", "owner")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await _internal.GetAsync($"/internal/boards/{_board.Id}/access")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Test]
    public async Task A_deleted_board_has_no_role_for_anybody()
    {
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ElysionDbContext>();
            db.Remove(await db.Set<Board>().FindAsync(_board.Id) ?? throw new InvalidOperationException());
            await db.SaveChangesAsync();
        }

        (await AskAsync(_board.Id.ToString(), "owner")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    private Task<HttpResponseMessage> AskManyAsync(string boardId, params string?[] subjects) =>
        _internal.PostAsJsonAsync($"/internal/boards/{boardId}/access", new { subjects });

    [Test]
    public async Task Several_people_get_their_roles_in_one_call_and_everybody_asked_about_is_named()
    {
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ElysionDbContext>();
            var gone = NewUser("gone");
            gone.DeactivatedAt = Now;
            db.AddRange(gone, BoardMembership.Create(_board.Id, gone.Id, BoardRole.Editor, Now));
            await db.SaveChangesAsync();
        }

        var response =
            await AskManyAsync(_board.Id.ToString(), "owner", "editor", "stranger", "gone", "nobody", "owner");

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        // The raw text: "no role" has to be an explicit null, a missing one means something else to the realtime service.
        (await response.Content.ReadAsStringAsync()).ShouldBe(
            """{"roles":[{"subject":"owner","role":"Owner"},{"subject":"editor","role":"Editor"},{"subject":"stranger","role":null},{"subject":"gone","role":null},{"subject":"nobody","role":null}]}""");
    }

    [TestCase("0199d0a0-0000-7000-8000-000000000001")]
    [TestCase("default")]
    public async Task A_board_that_does_not_exist_gives_none_for_each(string boardId)
    {
        var response = await AskManyAsync(boardId, "owner", "editor");

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await response.Content.ReadFromJsonAsync<BoardAccessResponse>())!.Roles.ShouldBe(
            [new SubjectRoleDto("owner", null), new SubjectRoleDto("editor", null)]);
    }

    [Test]
    public async Task Asking_about_nobody_is_an_empty_answer_and_a_body_without_usable_subjects_is_refused()
    {
        var url = $"/internal/boards/{_board.Id}/access";

        (await (await AskManyAsync(_board.Id.ToString())).Content.ReadFromJsonAsync<BoardAccessResponse>())!.Roles
            .ShouldBeEmpty();
        (await AskManyAsync(_board.Id.ToString(), "owner", null)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await _internal.PostAsJsonAsync(url, new { })).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Test]
    public async Task Only_the_realtime_services_token_opens_it()
    {
        using var anonymous = _factory.CreateClient();
        using var user = _factory.CreateAuthenticatedClient("owner");
        var url = $"/internal/boards/{_board.Id}/access?sub=owner";

        (await anonymous.GetAsync(url)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await user.GetAsync(url)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);

        var body = new { subjects = new[] { "owner" } };
        (await anonymous.PostAsJsonAsync(url, body)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await user.PostAsJsonAsync(url, body)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }
}
