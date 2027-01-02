using System.Reflection;

using Elysion.BusinessBackend.Api.Entities;

namespace Elysion.BusinessBackend.Api.Data;

/// <summary>
/// The templates every installation has, once per language. Their scenes are the embedded files in <c>Templates/</c>
/// (English) and <c>Templates/de/</c> (German), made of the canvas's own sticky notes, each read once. They are not in the
/// database; ids and dates are fixed, so they are the same in every installation, in every language and after every restart.
/// </summary>
public static class BuiltInTemplates
{
    /// <summary>The "Welcome to Elysion" template, the content of every person's sample board (#960).</summary>
    public static readonly Guid WelcomeId = Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b04");

    private static readonly DateTimeOffset CreatedAt = new(2026, 10, 6, 0, 0, 0, TimeSpan.Zero);

    private static readonly Definition[] Definitions =
    [
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b01",
            "retrospective",
            new("Retrospective", "Three columns for what went well, what to improve and the actions that follow."),
            new("Retrospektive",
                "Drei Spalten für das, was gut lief, was besser werden soll, und die Maßnahmen daraus.")),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b02",
            "kanban",
            new("Kanban", "To do, Doing and Done columns with a few task cards."),
            new("Kanban", "Die Spalten „Zu erledigen“, „In Arbeit“ und „Erledigt“ mit einigen Aufgabenkarten.")),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b03",
            "brainstorming",
            new("Brainstorming", "A topic in the middle with room for ideas around it."),
            new("Brainstorming", "Ein Thema in der Mitte mit Platz für Ideen drumherum.")),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b04",
            "welcome",
            new("Welcome to Elysion", "Short notes on sticky notes, voting, the timer and sharing."),
            new("Willkommen bei Elysion", "Kurze Notizen zu Haftnotizen, Abstimmung, Timer und Teilen.")),
    ];

    private static readonly IReadOnlyList<Template> English = Load(d => d.English, "Templates");

    private static readonly IReadOnlyList<Template> German = Load(d => d.German, "Templates.de");

    /// <summary>
    /// All of them with their scenes, by name, in the language: <c>de</c> is German, everything else and null English.
    /// The instances are shared: nobody changes them.
    /// </summary>
    public static IReadOnlyList<Template> In(string? language) => language == "de" ? German : English;

    /// <summary>The built-in template with this id in the language (see <see cref="In"/>), or null.</summary>
    public static Template? Find(Guid id, string? language = null) => In(language).FirstOrDefault(t => t.Id == id);

    private static IReadOnlyList<Template> Load(Func<Definition, Texts> textsOf, string folder) =>
    [
        .. Definitions
            .Select(d => Template.Create(Guid.Parse(d.Id),
                textsOf(d).Name,
                textsOf(d).Description,
                ReadScene($"{folder}.{d.Resource}.excalidraw"),
                true,
                CreatedAt))
            .OrderBy(t => t.Name, StringComparer.Ordinal)
    ];

    private static string ReadScene(string resource)
    {
        var assembly = typeof(BuiltInTemplates).Assembly;
        var name = assembly.GetManifestResourceNames()
            .Single(n => n.EndsWith($".{resource}", StringComparison.Ordinal));
        using var reader = new StreamReader(assembly.GetManifestResourceStream(name)!);
        return reader.ReadToEnd();
    }

    private sealed record Texts(string Name, string Description);

    private sealed record Definition(string Id, string Resource, Texts English, Texts German);
}
