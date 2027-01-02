using System.Diagnostics.CodeAnalysis;
using System.Text.Json;

using Elysion.BusinessBackend.Api.Elements;

namespace Elysion.BusinessBackend.Api.Boards;

/// <summary>
/// What the scene of a template puts on a new board: its elements that are not deleted, in the order of the file, and its
/// agenda (null without one), both as the realtime service takes them (<see cref="IRealtimeElementWriter"/>).
/// </summary>
internal sealed record TemplateContent(JsonElement Elements, JsonElement? Agenda)
{
    /// <summary>The key under which the canvas keeps the agenda in an <c>.excalidraw</c> file.</summary>
    private const string AgendaKey = "elysionAgenda";

    /// <summary>The element types the realtime service writes without a file (<c>write-elements.ts</c>).</summary>
    private static readonly HashSet<string> WritableTypes =
        ["rectangle", "diamond", "ellipse", "arrow", "line", "freedraw", "text", "frame"];

    /// <summary>
    /// Reads a scene that <see cref="Entities.Template.IsValidScene"/> accepted. False, with the <paramref name="refusal"/> for
    /// the caller, when it cannot become a board this way: it has an image (the API uploads none) or an element of another
    /// type, or is larger than the realtime service takes.
    /// </summary>
    public static bool TryRead(string scene,
        [NotNullWhen(true)] out TemplateContent? content,
        [NotNullWhen(false)] out string? refusal)
    {
        content = null;
        using var file = JsonDocument.Parse(scene);
        var live = file.RootElement.GetProperty("elements").EnumerateArray().Where(e => !IsDeleted(e)).ToList();
        refusal = live.Select(RefusalOf).FirstOrDefault(r => r is not null);
        if (refusal is not null)
        {
            return false;
        }

        var agenda = file.RootElement.TryGetProperty(AgendaKey, out var items) && items.ValueKind == JsonValueKind.Array
            ? items.Clone()
            : (JsonElement?)null;
        var read = new TemplateContent(WithoutIndex(live), agenda);
        if (HttpRealtimeElementWriter.Body(ElementWriteMode.Replace, read.Elements, read.Agenda).Length
            > HttpRealtimeElementWriter.MaxBodyBytes)
        {
            refusal = "The template is too large to make a board from it through the API.";
            return false;
        }

        content = read;
        return true;
    }

    private static bool IsDeleted(JsonElement element) =>
        element.ValueKind == JsonValueKind.Object
        && element.TryGetProperty("isDeleted", out var deleted)
        && deleted.ValueKind == JsonValueKind.True;

    private static string? RefusalOf(JsonElement element)
    {
        var type = element.ValueKind == JsonValueKind.Object
                   && element.TryGetProperty("type", out var value)
                   && value.ValueKind == JsonValueKind.String
            ? value.GetString()!
            : null;
        return type switch
        {
            null => "The template has an element without a type.",
            "image" => "The template has images, which the API cannot put on a board.",
            _ when !WritableTypes.Contains(type) =>
                "The template has an element of a type that the API cannot put on a board.",
            _ => null,
        };
    }

    /// <summary>
    /// The elements without <c>index</c>: the order of the file is the drawing order, as when the browser opens it, and the
    /// realtime service gives new elements their index in the order of the list (a shipped scene has <c>null</c> there).
    /// </summary>
    private static JsonElement WithoutIndex(IEnumerable<JsonElement> elements)
    {
        using var buffer = new MemoryStream();
        using (var writer = new Utf8JsonWriter(buffer))
        {
            writer.WriteStartArray();
            foreach (var element in elements)
            {
                writer.WriteStartObject();
                foreach (var property in element.EnumerateObject().Where(p => !p.NameEquals("index")))
                {
                    property.WriteTo(writer);
                }

                writer.WriteEndObject();
            }

            writer.WriteEndArray();
        }

        using var list = JsonDocument.Parse(buffer.ToArray());
        return list.RootElement.Clone();
    }
}
