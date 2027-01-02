using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;

using Microsoft.Extensions.DependencyInjection;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

public class TemplatesApiTests
{
    internal static readonly string[] BuiltInNames =
    [
        "Architecture workshop",
        "Backlog refinement",
        "Big retrospective",
        "Brainstorming",
        "Kanban",
        "Postmortem",
        "Project kickoff",
        "Retrospective",
        "Sailboat retrospective",
        "Sprint planning",
        "Story mapping",
        "Welcome to Elysion",
    ];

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

    [Test]
    public async Task The_list_holds_the_built_in_templates_without_scenes()
    {
        var response = await _client.GetAsync("/templates");

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync();
        body.ShouldNotContain("\"scene\"");
        var list = JsonSerializer.Deserialize<List<TemplateSummaryDto>>(body, JsonSerializerOptions.Web)!;
        var createdAt = new DateTimeOffset(2026, 10, 6, 0, 0, 0, TimeSpan.Zero);
        // Boards refer to the ids, and the app of a release before #1361 translates by them: they never change.
        list.ShouldBe([
            new TemplateSummaryDto(Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b0c"),
                "Architecture workshop",
                "Context, quality goals, options and a decision, 90 minutes.",
                true,
                createdAt,
                "planning"),
            new TemplateSummaryDto(Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b07"),
                "Backlog refinement",
                "Understand, split and estimate stories until they are ready, 60 minutes.",
                true,
                createdAt,
                "planning"),
            new TemplateSummaryDto(Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b05"),
                "Big retrospective",
                "Eight areas in 75 minutes: mood, past actions, collect, prioritize, causes, actions, feedback.",
                true,
                createdAt,
                "retrospectives"),
            new TemplateSummaryDto(Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b03"),
                "Brainstorming",
                "A topic in the middle with room for ideas around it.",
                true,
                createdAt,
                "basics"),
            new TemplateSummaryDto(Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b02"),
                "Kanban",
                "To do, Doing and Done columns with a few task cards.",
                true,
                createdAt,
                "basics"),
            new TemplateSummaryDto(Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b0b"),
                "Postmortem",
                "What happened, why, and what we change, without blame, 60 minutes.",
                true,
                createdAt,
                "retrospectives"),
            new TemplateSummaryDto(Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b0a"),
                "Project kickoff",
                "Goal, roles, risks and the first steps of a project, 90 minutes.",
                true,
                createdAt,
                "planning"),
            new TemplateSummaryDto(Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b01"),
                "Retrospective",
                "Three columns for what went well, what to improve and the actions that follow.",
                true,
                createdAt,
                "retrospectives"),
            new TemplateSummaryDto(Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b06"),
                "Sailboat retrospective",
                "Wind, anchor, island and reefs: a retrospective in pictures, 60 minutes.",
                true,
                createdAt,
                "retrospectives"),
            new TemplateSummaryDto(Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b08"),
                "Sprint planning",
                "Goal, capacity, selection and plan for the next sprint, 90 minutes.",
                true,
                createdAt,
                "planning"),
            new TemplateSummaryDto(Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b09"),
                "Story mapping",
                "From the users' journey to the first release, 120 minutes.",
                true,
                createdAt,
                "planning"),
            new TemplateSummaryDto(Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b04"),
                "Welcome to Elysion",
                "Short notes on sticky notes, voting, the timer and sharing.",
                true,
                createdAt,
                "basics"),
        ]);
    }

    [Test]
    public async Task In_German_the_list_has_the_same_templates_with_German_names_and_descriptions()
    {
        var english = (await _client.GetFromJsonAsync<List<TemplateSummaryDto>>("/templates?language=en"))!;

        var german = (await _client.GetFromJsonAsync<List<TemplateSummaryDto>>("/templates?language=de"))!;

        german.Select(t => (t.Id.ToString()[^2..], t.Name, t.Description))
            .ShouldBe([
                ("0c",
                    "Architektur-Workshop",
                    "Kontext, Qualitätsziele, Optionen und eine Entscheidung, 90 Minuten."),
                ("07",
                    "Backlog Refinement",
                    "Storys verstehen, schneiden und schätzen, bis sie bereit sind, 60 Minuten."),
                ("03",
                    "Brainstorming",
                    "Ein Thema in der Mitte mit Platz für Ideen drumherum."),
                ("05",
                    "Große Retrospektive",
                    "Acht Bereiche in 75 Minuten: Stimmung, alte Maßnahmen, Sammeln, Gewichten, Ursachen, Konsequenzen, Feedback."),
                ("02",
                    "Kanban",
                    "Die Spalten „Zu erledigen“, „In Arbeit“ und „Erledigt“ mit einigen Aufgabenkarten."),
                ("0b",
                    "Post-mortem",
                    "Was geschah, warum, und was wir ändern, ohne Schuldzuweisung, 60 Minuten."),
                ("0a",
                    "Projekt-Kickoff",
                    "Ziel, Rollen, Risiken und die ersten Schritte eines Projekts, 90 Minuten."),
                ("01",
                    "Retrospektive",
                    "Drei Spalten für das, was gut lief, was besser werden soll, und die Maßnahmen daraus."),
                ("06",
                    "Segelboot-Retrospektive",
                    "Wind, Anker, Insel und Riffe: eine Retrospektive in Bildern, 60 Minuten."),
                ("08",
                    "Sprint Planning",
                    "Ziel, Kapazität, Auswahl und Plan für den nächsten Sprint, 90 Minuten."),
                ("09",
                    "Story Mapping",
                    "Vom Weg der Nutzer zum ersten Release, 120 Minuten."),
                ("04",
                    "Willkommen bei Elysion",
                    "Kurze Notizen zu Haftnotizen, Abstimmung, Timer und Teilen."),
            ]);
        german.Select(t => t.Id).ShouldBe(english.Select(t => t.Id), ignoreOrder: true);
    }

    [TestCase("01", "Went well|To improve|Actions|Add a note", "Lief gut|Zu verbessern|Maßnahmen|Notiz hinzufügen")]
    [TestCase("02", "To do|Doing|Done|Task", "Zu erledigen|In Arbeit|Erledigt|Aufgabe")]
    [TestCase("03", "Topic|Idea", "Thema|Idee")]
    [TestCase("04",
        "Welcome to Elysion|Add a note with\nSticky note in\nthe toolbar|Double-click a note\nto change its text|"
        + "Drag notes to\ngroup them|Voting in the top bar:\neveryone votes\non the notes|"
        + "Timer in the top bar\nkeeps a session\non time|Share invites others\nto this board|"
        + "Delete this board\nwhen you no longer\nneed it",
        "Willkommen bei Elysion|Mit Haftnotiz in der\nWerkzeugleiste eine\nNotiz hinzufügen|"
        + "Doppelklick auf eine\nNotiz ändert\nihren Text|Notizen ziehen,\num sie zu gruppieren|"
        + "Abstimmung oben:\nalle stimmen über\ndie Notizen ab|Der Timer oben\nhält eine Sitzung\nim Zeitplan|"
        + "Mit Teilen lädst du\nandere zu diesem\nBoard ein|Lösche dieses Board,\nwenn du es nicht\nmehr brauchst")]
    public async Task One_template_comes_with_the_texts_of_the_language(string id, string english, string german)
    {
        var path = $"/templates/0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b{id}";

        (await TextsAsync(path)).ShouldBe(english.Split('|'), ignoreOrder: true);
        (await TextsAsync($"{path}?language=de")).ShouldBe(german.Split('|'), ignoreOrder: true);
    }

    /// <summary>The different texts on the board of a template, as they are shown and as they were typed.</summary>
    private async Task<List<string>> TextsAsync(string path)
    {
        var template = await _client.GetFromJsonAsync<TemplateDto>(path);
        using var scene = JsonDocument.Parse(template!.Scene);
        return scene.RootElement.GetProperty("elements")
            .EnumerateArray()
            .Where(e => e.GetProperty("type").GetString() == "text")
            .SelectMany(e => new[] { e.GetProperty("text").GetString()!, e.GetProperty("originalText").GetString()! })
            .Distinct()
            .ToList();
    }

    [TestCase("?language=")]
    [TestCase("?language=fr")]
    [TestCase("?language=de&language=de")]
    public async Task Another_language_is_answered_in_English(string query)
    {
        (await _client.GetFromJsonAsync<List<TemplateSummaryDto>>($"/templates{query}"))!.Select(t => t.Name)
            .ShouldBe(BuiltInNames);
        (await _client.GetFromJsonAsync<TemplateDto>($"/templates/{BuiltInTemplates.WelcomeId}{query}"))!.Name
            .ShouldBe("Welcome to Elysion");
    }

    [Test]
    public async Task A_users_template_does_not_depend_on_the_language()
    {
        var saved = await SaveAsync(_client, "Kanban");

        (await _client.GetFromJsonAsync<List<TemplateSummaryDto>>("/templates?language=de"))!.Single(t => !t.IsBuiltIn)
            .ShouldBe(new TemplateSummaryDto(saved.Id, saved.Name, saved.Description, false, saved.CreatedAt, null));
        (await _client.GetFromJsonAsync<TemplateDto>($"/templates/{saved.Id}?language=de")).ShouldBe(saved);
    }

    /// <summary>The rows that releases before #1365 seeded are still in the database after an update.</summary>
    [Test]
    public async Task Built_in_rows_left_in_the_database_are_ignored()
    {
        var unknownId = Guid.NewGuid();
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ElysionDbContext>();
            db.Templates.AddRange(
                Template.Create(BuiltInTemplates.WelcomeId, "Old welcome", "", Scene, true, DateTimeOffset.UnixEpoch),
                Template.Create(unknownId, "Dropped", "", Scene, true, DateTimeOffset.UnixEpoch));
            await db.SaveChangesAsync();
        }

        (await _client.GetFromJsonAsync<List<TemplateSummaryDto>>("/templates"))!.Select(t => t.Name)
            .ShouldBe(BuiltInNames);
        var welcome = await _client.GetFromJsonAsync<TemplateDto>($"/templates/{BuiltInTemplates.WelcomeId}");
        welcome!.Name.ShouldBe("Welcome to Elysion");
        welcome.Scene.ShouldNotBe(Scene);
        (await _client.GetAsync($"/templates/{unknownId}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await _client.DeleteAsync($"/templates/{BuiltInTemplates.WelcomeId}")).StatusCode
            .ShouldBe(HttpStatusCode.Forbidden);
    }

    [Test]
    public void A_built_in_id_is_never_stored_for_a_user()
    {
        using var scope = _factory.Services.CreateScope();
        var templates = scope.ServiceProvider.GetRequiredService<ITemplateRepository>();

        Should.Throw<ArgumentException>(() => templates.Add(
            Template.Create(BuiltInTemplates.WelcomeId, "Mine", "", Scene, false, DateTimeOffset.UnixEpoch, Guid.NewGuid())));
        Should.Throw<ArgumentException>(() => templates.Add(
            Template.Create(Guid.NewGuid(), "Nobody's", "", Scene, true, DateTimeOffset.UnixEpoch)));
    }

    [Test]
    public async Task A_users_templates_follow_the_built_in_ones_by_name()
    {
        foreach (var name in new[] { "Planning", "Agenda", "Workshop" })
        {
            await SaveAsync(_client, name);
        }

        (await _client.GetFromJsonAsync<List<TemplateSummaryDto>>("/templates"))!.Select(t => t.Name)
            .ShouldBe([.. BuiltInNames, "Agenda", "Planning", "Workshop"]);
    }

    [Test]
    public async Task One_template_names_its_group_and_a_users_own_has_none()
    {
        var saved = await SaveAsync(_client, "Mine");

        var welcome = await _client.GetFromJsonAsync<TemplateDto>($"/templates/{BuiltInTemplates.WelcomeId}");
        var mine = await _client.GetFromJsonAsync<TemplateDto>($"/templates/{saved.Id}");

        saved.Group.ShouldBeNull();
        welcome!.Group.ShouldBe("basics");
        mine!.Group.ShouldBeNull();
    }

    [Test]
    public async Task One_template_comes_with_its_scene()
    {
        var summary = (await _client.GetFromJsonAsync<List<TemplateSummaryDto>>("/templates"))![0];

        var template = await _client.GetFromJsonAsync<TemplateDto>($"/templates/{summary.Id}");

        template!.Name.ShouldBe(summary.Name);
        template.Scene.ShouldContain("\"excalidraw\"");
    }

    [Test]
    public async Task An_unknown_template_and_a_non_guid_id_are_404()
    {
        (await _client.GetAsync($"/templates/{Guid.NewGuid()}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await _client.GetAsync("/templates/nope")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Test]
    public async Task Without_a_token_the_catalog_is_401()
    {
        using var anonymous = _factory.CreateClient();

        (await anonymous.GetAsync("/templates")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    private const string Scene = """{"type":"excalidraw","version":2,"elements":[]}""";

    private static CreateTemplateRequest Request(string? name = "My template",
        string? description = "Mine",
        string? scene = Scene) => new(name, description, scene);

    private static async Task<TemplateDto> SaveAsync(HttpClient client, string name = "My template")
    {
        var response = await client.PostAsJsonAsync("/templates", Request(name));
        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<TemplateDto>())!;
    }

    [Test]
    public async Task Saving_a_template_answers_201_with_its_scene_and_it_shows_up_in_the_list()
    {
        var response = await _client.PostAsJsonAsync("/templates", Request("  Planning  "));

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
        var saved = (await response.Content.ReadFromJsonAsync<TemplateDto>())!;
        saved.Name.ShouldBe("Planning");
        saved.IsBuiltIn.ShouldBeFalse();
        saved.Scene.ShouldBe(Scene);
        response.Headers.Location!.AbsolutePath.ShouldBe($"/templates/{saved.Id}");
        var list = (await _client.GetFromJsonAsync<List<TemplateSummaryDto>>("/templates"))!;
        list.Select(t => t.Name)
            .ShouldBe([.. BuiltInNames, "Planning"]); // built-in first
        (await _client.GetFromJsonAsync<TemplateDto>($"/templates/{saved.Id}"))!.Scene.ShouldBe(Scene);
    }

    [Test]
    public async Task A_user_template_is_private_to_its_owner()
    {
        var saved = await SaveAsync(_client);
        using var other = _factory.CreateAuthenticatedClient("kc-sub-2");

        (await other.GetFromJsonAsync<List<TemplateSummaryDto>>("/templates"))!.Select(t => t.Name)
            .ShouldBe(BuiltInNames);
        (await other.GetAsync($"/templates/{saved.Id}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await other.DeleteAsync($"/templates/{saved.Id}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await _client.GetAsync($"/templates/{saved.Id}")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Test]
    public async Task The_owner_deletes_their_template_and_it_is_gone()
    {
        var saved = await SaveAsync(_client);

        (await _client.DeleteAsync($"/templates/{saved.Id}")).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await _client.GetAsync($"/templates/{saved.Id}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await _client.DeleteAsync($"/templates/{saved.Id}")).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Test]
    public async Task A_built_in_template_cannot_be_deleted()
    {
        var builtIn = (await _client.GetFromJsonAsync<List<TemplateSummaryDto>>("/templates"))![0];

        (await _client.DeleteAsync($"/templates/{builtIn.Id}")).StatusCode.ShouldBe(HttpStatusCode.Forbidden);

        (await _client.GetAsync($"/templates/{builtIn.Id}")).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [TestCase(null)]
    [TestCase("   ")]
    public async Task Saving_without_a_name_is_a_bad_request(string? name)
    {
        var response = await _client.PostAsJsonAsync("/templates", Request(name));

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync()).ShouldContain("\"name\"");
    }

    [Test]
    public async Task Saving_a_name_or_description_that_is_too_long_is_a_bad_request()
    {
        (await _client.PostAsJsonAsync("/templates", Request(new string('x', Template.MaxNameLength + 1))))
            .StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await _client.PostAsJsonAsync("/templates",
                Request(description: new string('x', Template.MaxDescriptionLength + 1))))
            .StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [TestCase(null)]
    [TestCase("")]
    [TestCase("not json")]
    [TestCase("""{"hello":"world"}""")]
    [TestCase("""{"type":"excalidraw"}""")]
    [TestCase("""{"type":"other","elements":[]}""")]
    [TestCase("[]")]
    public async Task Saving_something_that_is_not_an_excalidraw_file_is_a_bad_request(string? scene)
    {
        var response = await _client.PostAsJsonAsync("/templates", Request(scene: scene));

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync()).ShouldContain("\"scene\"");
        (await _client.GetFromJsonAsync<List<TemplateSummaryDto>>("/templates"))!.Count.ShouldBe(BuiltInNames.Length);
    }

    [Test]
    public async Task Saving_a_scene_over_the_size_limit_is_a_bad_request()
    {
        var padding = new string('x', Template.MaxSceneLength);
        var scene = $$"""{"type":"excalidraw","elements":[],"padding":"{{padding}}"}""";

        (await _client.PostAsJsonAsync("/templates", Request(scene: scene)))
            .StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Test]
    public async Task Saving_and_deleting_need_a_token()
    {
        using var anonymous = _factory.CreateClient();

        (await anonymous.PostAsJsonAsync("/templates", Request())).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await anonymous.DeleteAsync($"/templates/{Guid.NewGuid()}")).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Test]
    public void The_entity_refuses_a_scene_that_is_not_a_file_and_a_built_in_template_with_an_owner()
    {
        Should.Throw<ArgumentException>(() =>
            Template.Create(Guid.NewGuid(), "n", "", "nope", false, DateTimeOffset.UtcNow, Guid.NewGuid()));
        Should.Throw<ArgumentException>(() =>
            Template.Create(Guid.NewGuid(), "n", "", Scene, true, DateTimeOffset.UtcNow, Guid.NewGuid()));
        Should.Throw<ArgumentException>(() =>
            Template.Create(Guid.NewGuid(), "n", "", Scene, false, DateTimeOffset.UtcNow));
    }

    [TestCase("05", "big-retro")]
    [TestCase("06", "sailboat-retro")]
    [TestCase("07", "backlog-refinement")]
    [TestCase("08", "sprint-planning")]
    [TestCase("09", "story-mapping")]
    [TestCase("0a", "project-kickoff")]
    [TestCase("0b", "postmortem")]
    [TestCase("0c", "architecture-workshop")]
    public async Task A_workshop_template_is_its_file_with_an_agenda_linked_to_its_frames(string id, string file)
    {
        foreach (var language in new[] { "en", "de" })
        {
            var template = await _client.GetFromJsonAsync<TemplateDto>(
                $"/templates/0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b{id}?language={language}");

            await using var resource = typeof(BuiltInTemplates).Assembly.GetManifestResourceStream(
                typeof(BuiltInTemplates).Assembly.GetManifestResourceNames()
                    .Single(n => n.EndsWith($".workshops.{language}.{file}.excalidraw", StringComparison.Ordinal)))!;
            using var reader = new StreamReader(resource);
            template!.Scene.ShouldBe(await reader.ReadToEndAsync());
            using var document = JsonDocument.Parse(template.Scene);
            var frames = document.RootElement.GetProperty("elements")
                .EnumerateArray()
                .Where(e => e.GetProperty("type").GetString() == "frame")
                .Select(e => e.GetProperty("id").GetString())
                .ToList();
            var linked = document.RootElement.GetProperty("elysionAgenda")
                .EnumerateArray()
                .Select(i => i.GetProperty("frameId").GetString())
                .ToList();
            linked.ShouldNotBeEmpty();
            linked.ShouldBeSubsetOf(frames);
        }
    }

    [TestCase("en")]
    [TestCase("de")]
    public void Every_built_in_scene_is_a_valid_excalidraw_file_with_elements(string language)
    {
        var all = BuiltInTemplates.In(language);

        all.Count.ShouldBe(12);
        foreach (var template in all)
        {
            using var document = JsonDocument.Parse(template.Scene);
            var root = document.RootElement;
            root.GetProperty("type").GetString().ShouldBe("excalidraw", template.Name);
            root.GetProperty("elements").GetArrayLength().ShouldBeGreaterThan(0, template.Name);
            var ids = root.GetProperty("elements")
                .EnumerateArray()
                .Select(e => e.GetProperty("id").GetString())
                .ToList();
            ids.Distinct().Count().ShouldBe(ids.Count, $"{template.Name} has duplicate element ids");
        }
    }
}
