using System.Text.Json.Nodes;

using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Entities;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>A built-in template is the same board in every language: only its texts differ (#1361).</summary>
public class BuiltInTemplateLanguagesTests
{
    [Test]
    public void Every_built_in_template_has_a_scene_of_its_own_in_German()
    {
        var english = BuiltInTemplates.In("en");

        BuiltInTemplates.In("de").Select(t => t.Id).ShouldBe(english.Select(t => t.Id), ignoreOrder: true);
        foreach (var template in english)
        {
            German(template).Scene.ShouldNotBe(template.Scene, template.Name);
        }
    }

    [Test]
    public void The_languages_of_a_built_in_template_differ_only_in_texts()
    {
        foreach (var template in BuiltInTemplates.In("en"))
        {
            StructureOf(German(template).Scene).ShouldBe(StructureOf(template.Scene), template.Name);
        }
    }

    private const string Scene = """
                                 {
                                   "elements": [
                                     { "id": "f", "type": "frame", "name": "Collect" },
                                     { "id": "n", "type": "rectangle", "frameId": "f", "customData": { "elysionSlot": "s" },
                                       "boundElements": [{ "id": "t", "type": "text" }] },
                                     { "id": "t", "type": "text", "containerId": "n", "text": "Note", "originalText": "Note" },
                                     { "id": "a", "type": "arrow", "startBinding": { "elementId": "n", "gap": 1 },
                                       "endBinding": { "elementId": "f", "gap": 1 } }
                                   ],
                                   "elysionAgenda": [{ "id": "i", "title": "Collect", "durationMin": 5, "frameId": "f" }]
                                 }
                                 """;

    [TestCase("\"id\": \"a\"")]
    [TestCase("\"type\": \"rectangle\"")]
    [TestCase("\"containerId\": \"n\"")]
    [TestCase("[{ \"id\": \"t\"")]
    [TestCase("\"startBinding\": { \"elementId\": \"n\"")]
    [TestCase("\"endBinding\": { \"elementId\": \"f\"")]
    [TestCase("\"type\": \"rectangle\", \"frameId\": \"f\"")]
    [TestCase("\"elysionSlot\": \"s\"")]
    [TestCase("\"id\": \"i\"")]
    [TestCase("\"durationMin\": 5")]
    [TestCase("\"durationMin\": 5, \"frameId\": \"f\"")]
    public void The_comparison_finds_a_difference_in(string part)
    {
        Scene.ShouldContain(part);
        var changed = part.EndsWith('5') ? part[..^1] + "6" : part[..^1] + "x\"";

        StructureOf(Scene.Replace(part, changed)).ShouldNotBe(StructureOf(Scene));
    }

    [TestCase("Collect")]
    [TestCase("Note")]
    public void The_comparison_allows_other_texts(string text) =>
        StructureOf(Scene.Replace(text, "Anders")).ShouldBe(StructureOf(Scene));

    private static Template German(Template template) => BuiltInTemplates.Find(template.Id, "de").ShouldNotBeNull();

    /// <summary>What may not differ between the languages: a line per element, in order, and one per item of the agenda.</summary>
    private static List<string> StructureOf(string scene)
    {
        var root = JsonNode.Parse(scene)!;
        var elements = root["elements"]!.AsArray()
            .Select(e => Line(e!["id"],
                e["type"],
                e["frameId"],
                e["containerId"],
                e["boundElements"],
                e["startBinding"]?["elementId"],
                e["endBinding"]?["elementId"],
                e["customData"]));
        var agenda = (root["elysionAgenda"]?.AsArray() ?? [])
            .Select(i => Line(i!["id"], i["durationMin"], i["frameId"]));
        return [.. elements, "agenda", .. agenda];
    }

    private static string Line(params JsonNode?[] values) =>
        string.Join(" | ", values.Select(v => v?.ToJsonString() ?? "-"));
}
