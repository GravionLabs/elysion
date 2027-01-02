using System.Net;
using System.Net.Http.Json;

using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Endpoints;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Onboarding;

using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>The first run (#960): one sample board per person, with the welcome template for its canvas.</summary>
public class OnboardingApiTests
{
    private SqliteDatabase _database = null!;
    private ApiFactory _factory = null!;
    private HttpClient _client = null!;

    [SetUp]
    public void SetUp()
    {
        // A relational database: the "once" rests on conditional updates in a transaction, which the in-memory provider lacks.
        // Every request has a connection of its own, so requests can really run in parallel.
        _database = new SqliteDatabase(concurrent: true);
        _factory = new ApiFactory { Sqlite = _database };
        _client = _factory.CreateAuthenticatedClient("first-run");
    }

    [TearDown]
    public void TearDown()
    {
        _client.Dispose();
        _factory.Dispose();
        _database.Dispose();
    }

    private static Task<HttpResponseMessage> AskForSampleBoard(HttpClient client, string? language = "en") =>
        client.PostAsJsonAsync("/boards/sample", new SampleBoardRequest(language));

    private static async Task<T> InDatabaseAsync<T>(WebApplicationFactory<Program> factory,
        Func<ElysionDbContext, Task<T>> query)
    {
        using var scope = factory.Services.CreateScope();
        return await query(scope.ServiceProvider.GetRequiredService<ElysionDbContext>());
    }

    [Test]
    public async Task The_first_call_makes_the_sample_board_with_the_welcome_template_and_the_person_owns_it()
    {
        var response = await AskForSampleBoard(_client);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var board = (await response.Content.ReadFromJsonAsync<BoardDto>())!;
        board.Name.ShouldBe("Welcome to Elysion");
        board.StarterTemplateId.ShouldBe(BuiltInTemplates.WelcomeId);
        response.Headers.Location!.AbsolutePath.ShouldBe($"/boards/{board.Id}");
        var list = (await _client.GetFromJsonAsync<List<BoardDto>>("/boards"))!;
        list.Select(b => b.Id).ShouldBe([board.Id]);
        (await _client.GetFromJsonAsync<MembershipDto>($"/boards/{board.Id}/membership/me"))!.Role.ShouldBe("Owner");
    }

    [Test]
    public async Task The_sample_board_is_made_once_per_person()
    {
        (await AskForSampleBoard(_client)).StatusCode.ShouldBe(HttpStatusCode.Created);

        (await AskForSampleBoard(_client)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await AskForSampleBoard(_client, "de")).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await _client.GetFromJsonAsync<List<BoardDto>>("/boards"))!.Count.ShouldBe(1);
        var onboardedAt = await InDatabaseAsync(_factory,
            db => db.Users.Where(u => u.Subject == "first-run").Select(u => u.OnboardedAt).SingleAsync());
        onboardedAt.ShouldNotBeNull();
    }

    [Test]
    public async Task Parallel_first_calls_make_one_sample_board()
    {
        await _client
            .GetAsync("/boards"); // provisions the person, so the calls race on onboarding, not on provisioning

        var responses =
            await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => Task.Run(() => AskForSampleBoard(_client))));

        responses.Count(r => r.StatusCode == HttpStatusCode.Created).ShouldBe(1);
        responses.Count(r => r.StatusCode == HttpStatusCode.NoContent).ShouldBe(5);
        (await _client.GetFromJsonAsync<List<BoardDto>>("/boards"))!.Count.ShouldBe(1);
    }

    [Test]
    public async Task Another_person_gets_their_own_sample_board()
    {
        (await AskForSampleBoard(_client)).StatusCode.ShouldBe(HttpStatusCode.Created);
        using var other = _factory.CreateAuthenticatedClient("first-run-2");

        (await AskForSampleBoard(other)).StatusCode.ShouldBe(HttpStatusCode.Created);

        (await other.GetFromJsonAsync<List<BoardDto>>("/boards"))!.Count.ShouldBe(1);
    }

    [Test]
    public async Task A_deleted_sample_board_is_not_made_again()
    {
        var board = (await (await AskForSampleBoard(_client)).Content.ReadFromJsonAsync<BoardDto>())!;

        (await _client.DeleteAsync($"/boards/{board.Id}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await AskForSampleBoard(_client)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await _client.GetFromJsonAsync<List<BoardDto>>("/boards"))!.ShouldBeEmpty();
    }

    [TestCase("de", OnboardingEndpoints.GermanSampleBoardName)]
    [TestCase("DE", OnboardingEndpoints.GermanSampleBoardName)]
    [TestCase("en", OnboardingEndpoints.EnglishSampleBoardName)]
    [TestCase("fr", OnboardingEndpoints.EnglishSampleBoardName)]
    [TestCase(null, OnboardingEndpoints.EnglishSampleBoardName)]
    public async Task The_board_is_named_in_the_language_of_the_interface(string? language, string name)
    {
        var board = (await (await AskForSampleBoard(_client, language)).Content.ReadFromJsonAsync<BoardDto>())!;

        board.Name.ShouldBe(name);
    }

    [Test]
    public async Task The_setting_turns_it_off_and_the_person_counts_as_onboarded()
    {
        using var off = _factory.WithWebHostBuilder(builder =>
            builder.UseSetting(OnboardingOptions.SampleBoardEnabledSetting, "false"));
        using var client = off.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", ApiFactory.CreateToken("first-run-off"));

        (await AskForSampleBoard(client)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await client.GetFromJsonAsync<List<BoardDto>>("/boards"))!.ShouldBeEmpty();
        var onboardedAt = await InDatabaseAsync(off,
            db => db.Users.Where(u => u.Subject == "first-run-off").Select(u => u.OnboardedAt).SingleAsync());
        onboardedAt.ShouldNotBeNull();
    }

    [Test]
    public async Task Taking_the_starter_template_answers_it_once_and_takes_it_off_the_board()
    {
        var board = (await (await AskForSampleBoard(_client)).Content.ReadFromJsonAsync<BoardDto>())!;

        var first = await _client.DeleteAsync($"/boards/{board.Id}/starter-template");
        first.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await first.Content.ReadFromJsonAsync<StarterTemplateDto>())!.TemplateId.ShouldBe(BuiltInTemplates.WelcomeId);

        (await _client.DeleteAsync($"/boards/{board.Id}/starter-template")).StatusCode
            .ShouldBe(HttpStatusCode.NoContent);
        (await _client.GetFromJsonAsync<BoardDto>($"/boards/{board.Id}"))!.StarterTemplateId.ShouldBeNull();
    }

    [Test]
    public async Task Parallel_calls_hand_out_the_starter_template_once()
    {
        var board = (await (await AskForSampleBoard(_client)).Content.ReadFromJsonAsync<BoardDto>())!;

        var responses = await Task.WhenAll(Enumerable.Range(0, 6)
            .Select(_ => Task.Run(() => _client.DeleteAsync($"/boards/{board.Id}/starter-template"))));

        responses.Count(r => r.StatusCode == HttpStatusCode.OK).ShouldBe(1);
        responses.Count(r => r.StatusCode == HttpStatusCode.NoContent).ShouldBe(5);
    }

    [Test]
    public async Task A_board_made_by_hand_has_no_starter_template()
    {
        var created = await _client.PostAsJsonAsync("/boards", new CreateBoardRequest("Plain"));
        var board = (await created.Content.ReadFromJsonAsync<BoardDto>())!;

        board.StarterTemplateId.ShouldBeNull();
        (await _client.DeleteAsync($"/boards/{board.Id}/starter-template")).StatusCode
            .ShouldBe(HttpStatusCode.NoContent);
    }

    [Test]
    public async Task Only_a_person_with_write_access_can_take_the_starter_template()
    {
        var board = (await (await AskForSampleBoard(_client)).Content.ReadFromJsonAsync<BoardDto>())!;
        using var stranger = _factory.CreateAuthenticatedClient("stranger");
        await stranger.GetAsync("/boards"); // provisions the stranger
        var viewerId = await InDatabaseAsync(_factory,
            db => db.Users.Where(u => u.Subject == "stranger").Select(u => u.Id).SingleAsync());

        (await stranger.DeleteAsync($"/boards/{board.Id}/starter-template")).StatusCode
            .ShouldBe(HttpStatusCode.NotFound);

        await InDatabaseAsync(_factory,
            async db =>
            {
                db.Add(BoardMembership.Create(board.Id, viewerId, BoardRole.Viewer, DateTimeOffset.UtcNow));
                return await db.SaveChangesAsync();
            });
        (await stranger.DeleteAsync($"/boards/{board.Id}/starter-template")).StatusCode
            .ShouldBe(HttpStatusCode.Forbidden);
        (await _client.GetFromJsonAsync<BoardDto>($"/boards/{board.Id}"))!.StarterTemplateId
            .ShouldBe(BuiltInTemplates.WelcomeId);
    }

    [Test]
    public async Task Asking_without_a_body_is_answered_in_English()
    {
        var response = await _client.PostAsync("/boards/sample", null);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        (await response.Content.ReadFromJsonAsync<BoardDto>())!.Name.ShouldBe(
            OnboardingEndpoints.EnglishSampleBoardName);
    }

    [Test]
    public async Task The_sample_board_needs_a_token()
    {
        using var anonymous = _factory.CreateClient();

        (await AskForSampleBoard(anonymous)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }
}
