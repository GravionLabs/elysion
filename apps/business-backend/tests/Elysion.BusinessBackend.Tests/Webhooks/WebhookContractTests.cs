using System.Net.Http.Json;
using System.Text.Json;

using Elysion.BusinessBackend.Api.Webhooks;

using Shouldly;

namespace Elysion.BusinessBackend.Tests.Webhooks;

/// <summary>The schema of the webhook deliveries, which receivers rely on (ADR 0037, area 1).</summary>
public static class WebhookContract
{
    public const string File = "apps/business-backend/contracts/webhooks.v1.schema.json";

    public static JsonElement Read()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "webhooks.v1.schema.json");
        using var document = JsonDocument.Parse(System.IO.File.ReadAllText(path));
        return document.RootElement.Clone();
    }
}

/// <summary>Every event the backend raises, as it is stored, against <see cref="WebhookContract"/> (#1238).</summary>
public class WebhookContractTests : WebhookTestBase
{
    [Test]
    public void The_schema_has_a_definition_for_every_event_type_and_for_the_test_event()
    {
        WebhookContract.Read()
            .GetProperty("$defs")
            .EnumerateObject()
            .Select(d => d.Name)
            .ShouldBe([.. WebhookEventTypes.All, WebhookEventTypes.Test],
                ignoreOrder: true,
                customMessage: $"Add the event type to {WebhookContract.File}.");
    }

    [Test]
    public async Task Every_event_the_backend_raises_matches_its_definition()
    {
        var instanceWide = (await RegisterAsync(path: "/admin/webhooks")).GetProperty("id").GetGuid();
        using var owner = As("owner");
        using var admin = As("admin");

        await RaiseBoardEventsAsync(owner);
        await RaiseMemberEventsAsync(owner);
        await RaiseCommentEventsAsync();
        var onBoard = (await RegisterAsync()).GetProperty("id").GetGuid();
        await SendAsync(admin.PostAsync($"/admin/webhooks/{instanceWide}/test", null));
        await SendAsync(owner.PostAsync($"/boards/{Board.Id}/webhooks/{onBoard}/test", null));
        await SendAsync(owner.DeleteAsync($"/boards/{Board.Id}"));

        var definitions = WebhookContract.Read().GetProperty("$defs");
        var deliveries = await Deliveries();
        var findings = new List<string>();
        var payloads = new List<JsonElement>();
        foreach (var delivery in deliveries)
        {
            var payload = JsonDocument.Parse(delivery.Payload).RootElement.Clone();
            payloads.Add(payload);
            if (!definitions.TryGetProperty(delivery.EventType, out var schema))
                findings.Add($"{delivery.EventType}: no definition");
            else
                findings.AddRange(PayloadSchema.Check(schema, payload).Select(f => $"{delivery.EventType}: {f}"));
        }

        findings.ShouldBeEmpty($"The payloads differ from {WebhookContract.File}.");
        deliveries.Select(d => d.EventType)
            .Distinct()
            .ShouldBe([.. WebhookEventTypes.All, WebhookEventTypes.Test], ignoreOrder: true);

        // The variants, so that this test cannot pass without having raised them.
        var created = Data(payloads, "board.created");
        created.ShouldContain(d => !Has(d, "duplicatedFrom") && !Has(d, "openedFrom"));
        created.ShouldContain(d => Has(d, "duplicatedFrom"));
        created.ShouldContain(d => Has(d, "openedFrom"));
        var names = Data(payloads, "snapshot.created").Select(d => d.GetProperty("name").ValueKind).ToList();
        names.ShouldContain(JsonValueKind.String);
        names.ShouldContain(JsonValueKind.Null);
        var actors = payloads.Select(p => p.GetProperty("actorId").ValueKind).ToList();
        actors.ShouldContain(JsonValueKind.String);
        actors.ShouldContain(JsonValueKind.Null);
    }

    private static bool Has(JsonElement data, string field) => data.TryGetProperty(field, out _);

    private static List<JsonElement> Data(List<JsonElement> payloads, string type) =>
        payloads.Where(p => p.GetProperty("type").GetString() == type).Select(p => p.GetProperty("data")).ToList();

    private static async Task<HttpResponseMessage> SendAsync(Task<HttpResponseMessage> request)
    {
        var response = await request;
        response.IsSuccessStatusCode.ShouldBeTrue(
            $"{response.RequestMessage!.RequestUri}: {await response.Content.ReadAsStringAsync()}");
        return response;
    }

    /// <summary><c>board.*</c> without the deletion, and <c>snapshot.created</c>.</summary>
    private async Task RaiseBoardEventsAsync(HttpClient owner)
    {
        await SendAsync(owner.PostAsync("/boards", Json(new { name = "New" })));
        await SendAsync(owner.PostAsync($"/boards/{Board.Id}/duplicate", null));
        await SaveDocumentAsync(null, [0x01]);
        var named = await SendAsync(owner.PostAsync($"/boards/{Board.Id}/snapshots", Json(new { name = "Kept" })));
        await SendAsync(owner.PostAsync($"/boards/{Board.Id}/snapshots", Json(new { })));
        var snapshot = (await named.Content.ReadFromJsonAsync<JsonElement>(Web)).GetProperty("id").GetGuid();
        await SendAsync(owner.PostAsync($"/boards/{Board.Id}/snapshots/{snapshot}/copy", null));
        await SendAsync(owner.PatchAsync($"/boards/{Board.Id}", Json(new { name = "Retro 2" })));
    }

    private async Task RaiseMemberEventsAsync(HttpClient owner)
    {
        var member = Users["stranger"].Id;
        await SendAsync(owner.PostAsync($"/boards/{Board.Id}/members", Json(new { userId = member, role = "Viewer" })));
        await SendAsync(owner.PatchAsync($"/boards/{Board.Id}/members/{member}", Json(new { role = "Editor" })));
        await SendAsync(owner.DeleteAsync($"/boards/{Board.Id}/members/{member}"));
    }

    private async Task RaiseCommentEventsAsync()
    {
        using var realtime = Factory.CreateInternalClient();
        var events = WebhookEventTypes.All.Where(t => t.StartsWith("comment.", StringComparison.Ordinal))
            .Select(type => new
            {
                type,
                threadId = "t-1",
                commentId = "m-1",
                authorId = "alice",
                at = "2026-01-02T03:04:05Z",
            });
        await SendAsync(realtime.PostAsync($"/internal/boards/{Board.Id}/comment-events", Json(new { events })));
    }
}

public class PayloadSchemaTests
{
    private static readonly JsonElement Schema = Parse("""
                                                       {
                                                         "type": "object",
                                                         "properties": {
                                                           "id": { "type": "string", "format": "uuid" },
                                                           "at": { "type": "string", "format": "date-time" },
                                                           "count": { "type": "integer" },
                                                           "role": { "type": "string", "enum": ["Owner"] },
                                                           "data": { "type": "object", "properties": { "name": { "type": ["string", "null"] } }, "required": ["name"] },
                                                           "from": { "type": "string" }
                                                         },
                                                         "required": ["id", "data"]
                                                       }
                                                       """);

    private const string Id = "0192f7a4-6f0e-7c3b-9d51-2a4b6c8d0e1f";

    private static JsonElement Parse(string json) => JsonDocument.Parse(json).RootElement.Clone();

    [TestCase($$$"""{"id":"{{{Id}}}","data":{"name":null}}""")]
    [TestCase($$$"""{"id":"{{{Id}}}","data":{"name":"a"},"from":"b","at":"2026-10-05T12:00:00.5+00:00","count":2}""")]
    public void A_payload_with_or_without_the_optional_fields_passes(string payload) =>
        PayloadSchema.Check(Schema, Parse(payload)).ShouldBeEmpty();

    [TestCase("""{"data":{"name":"a"}}""", "`id`: required field is missing")]
    [TestCase($$$"""{"id":"{{{Id}}}","data":{}}""", "`data.name`: required field is missing")]
    [TestCase($$$"""{"id":"{{{Id}}}","data":{"name":1}}""", "`data.name`: 1 is not of type [\"string\", \"null\"]")]
    [TestCase($$$"""{"id":null,"data":{"name":"a"}}""", "`id`: null is not of type \"string\"")]
    [TestCase($$$"""{"id":"{{{Id}}}","data":{"name":"a"},"count":1.5}""", "`count`: 1.5 is not of type \"integer\"")]
    [TestCase("""{"id":"1","data":{"name":"a"}}""", "`id`: \"1\" is not a uuid")]
    [TestCase($$$"""{"id":"{{{Id}}}","data":{"name":"a"},"at":"2026-10-05"}""",
        "`at`: \"2026-10-05\" is not a date-time")]
    [TestCase($$$"""{"id":"{{{Id}}}","data":{"name":"a"},"role":"Admin"}""",
        "`role`: \"Admin\" is not one of [\"Owner\"]")]
    [TestCase($$$"""{"id":"{{{Id}}}","data":{"name":"a","more":1}}""", "`data.more`: field is not named by the schema")]
    public void A_missing_wrong_or_unnamed_field_is_a_finding(string payload, string finding) =>
        PayloadSchema.Check(Schema, Parse(payload)).ShouldBe([finding]);

    [TestCase("""{"properties":{"a":{"pattern":"x"}}}""", "`a`: keyword `pattern` is not known to the checker")]
    [TestCase("""{"type":"number"}""", "payload: type `number` is not known to the checker")]
    [TestCase("""{"format":"email"}""", "payload: format `email` is not known to the checker")]
    public void What_the_checker_does_not_know_is_a_finding_also_where_the_payload_has_no_value(string schema,
        string finding) =>
        PayloadSchema.Check(Parse(schema), Parse("{}")).ShouldBe([finding]);
}
