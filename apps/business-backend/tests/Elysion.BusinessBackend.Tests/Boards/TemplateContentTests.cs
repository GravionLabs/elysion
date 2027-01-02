using System.Text.Json;

using Elysion.BusinessBackend.Api.Boards;

using Shouldly;

namespace Elysion.BusinessBackend.Tests.Boards;

/// <summary>What the scene of a template puts on a new board (#1386), and which scenes cannot become one.</summary>
[Category("UnitTest")]
public class TemplateContentTests
{
    private static string Scene(string elements, string more = "") =>
        $$"""{"type":"excalidraw","version":2,"elements":[{{elements}}]{{more}}}""";

    [Test]
    public void Keeps_the_order_and_every_field_but_the_index_and_leaves_out_deleted_elements()
    {
        var scene = Scene("""
                          {"id":"b","type":"frame","index":"a5","customData":{"elysionSlot":"Ideas"}},
                          {"id":"gone","type":"image","isDeleted":true},
                          {"id":"a","type":"text","index":null,"text":"Für"}
                          """);

        TemplateContent.TryRead(scene, out var content, out _).ShouldBeTrue();

        content!.Agenda.ShouldBeNull();
        JsonElement.DeepEquals(content.Elements,
                JsonDocument.Parse("""
                                   [{"id":"b","type":"frame","customData":{"elysionSlot":"Ideas"}},
                                    {"id":"a","type":"text","text":"Für"}]
                                   """)
                    .RootElement)
            .ShouldBeTrue();
    }

    [Test]
    public void Has_the_agenda_of_the_file_and_none_when_it_is_no_list()
    {
        TemplateContent.TryRead(Scene("", ""","elysionAgenda":[{"id":"i"}]"""), out var with, out _).ShouldBeTrue();
        TemplateContent.TryRead(Scene("", ""","elysionAgenda":"none" """), out var without, out _).ShouldBeTrue();

        with!.Agenda!.Value[0].GetProperty("id").GetString().ShouldBe("i");
        without!.Agenda.ShouldBeNull();
    }

    [TestCase("""{"id":"a","type":"image","fileId":"f"}""", "has images")]
    [TestCase("""{"id":"a","type":"embeddable"}""", "of a type that the API cannot put")]
    [TestCase("""{"id":"a"}""", "without a type")]
    [TestCase("7", "without a type")]
    public void Refuses_what_the_API_does_not_write_with_the_reason(string element, string reason)
    {
        TemplateContent.TryRead(Scene(element), out _, out var refusal).ShouldBeFalse();

        refusal.ShouldNotBeNull().ShouldContain(reason);
    }

    [Test]
    public void Refuses_a_scene_over_the_2_MiB_the_realtime_service_reads()
    {
        var text = new string('x', 2 * 1024 * 1024);

        TemplateContent.TryRead(Scene($$"""{"id":"a","type":"text","text":"{{text}}"}"""), out _, out var refusal)
            .ShouldBeFalse();

        refusal.ShouldNotBeNull().ShouldContain("too large");
    }
}
