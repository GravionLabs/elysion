using System.Reflection;

using Elysion.BusinessBackend.Api.Entities;

namespace Elysion.BusinessBackend.Api.Data;

/// <summary>
/// The templates every installation has, once per language. Their scenes are embedded files, each read once: those in
/// <c>Templates/</c> (English) and <c>Templates/de/</c> (German), made of the canvas's own sticky notes, and the workshop
/// templates in <c>Templates/workshops/en</c> and <c>.../de</c> (made by <c>scripts/workshop-templates</c>). They are not
/// in the database; ids and dates are fixed, so they are the same in every installation, in every language and after every restart.
/// </summary>
public static class BuiltInTemplates
{
    /// <summary>The "Welcome to Elysion" template, the content of every person's sample board (#960).</summary>
    public static readonly Guid WelcomeId = Guid.Parse("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b04");

    private static readonly DateTimeOffset CreatedAt = new(2026, 10, 6, 0, 0, 0, TimeSpan.Zero);

    // The groups under which the app lists them (#1367). The headings are texts of the app.
    private const string Basics = "basics";
    private const string Retrospectives = "retrospectives";
    private const string Planning = "planning";

    private static readonly Definition[] Definitions =
    [
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b01",
            "retrospective",
            Retrospectives,
            new("Retrospective", "Three columns for what went well, what to improve and the actions that follow."),
            new("Retrospektive",
                "Drei Spalten für das, was gut lief, was besser werden soll, und die Maßnahmen daraus.")),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b02",
            "kanban",
            Basics,
            new("Kanban", "To do, Doing and Done columns with a few task cards."),
            new("Kanban", "Die Spalten „Zu erledigen“, „In Arbeit“ und „Erledigt“ mit einigen Aufgabenkarten.")),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b03",
            "brainstorming",
            Basics,
            new("Brainstorming", "A topic in the middle with room for ideas around it."),
            new("Brainstorming", "Ein Thema in der Mitte mit Platz für Ideen drumherum.")),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b04",
            "welcome",
            Basics,
            new("Welcome to Elysion", "Short notes on sticky notes, voting, the timer and sharing."),
            new("Willkommen bei Elysion", "Kurze Notizen zu Haftnotizen, Abstimmung, Timer und Teilen.")),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b05",
            "big-retro",
            Retrospectives,
            new("Big retrospective",
                "Eight areas in 75 minutes: mood, past actions, collect, prioritize, causes, actions, feedback."),
            new("Große Retrospektive",
                "Acht Bereiche in 75 Minuten: Stimmung, alte Maßnahmen, Sammeln, Gewichten, Ursachen, Konsequenzen, Feedback."),
            IsWorkshop: true),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b06",
            "sailboat-retro",
            Retrospectives,
            new("Sailboat retrospective", "Wind, anchor, island and reefs: a retrospective in pictures, 60 minutes."),
            new("Segelboot-Retrospektive", "Wind, Anker, Insel und Riffe: eine Retrospektive in Bildern, 60 Minuten."),
            IsWorkshop: true),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b07",
            "backlog-refinement",
            Planning,
            new("Backlog refinement", "Understand, split and estimate stories until they are ready, 60 minutes."),
            new("Backlog Refinement", "Storys verstehen, schneiden und schätzen, bis sie bereit sind, 60 Minuten."),
            IsWorkshop: true),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b08",
            "sprint-planning",
            Planning,
            new("Sprint planning", "Goal, capacity, selection and plan for the next sprint, 90 minutes."),
            new("Sprint Planning", "Ziel, Kapazität, Auswahl und Plan für den nächsten Sprint, 90 Minuten."),
            IsWorkshop: true),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b09",
            "story-mapping",
            Planning,
            new("Story mapping", "From the users' journey to the first release, 120 minutes."),
            new("Story Mapping", "Vom Weg der Nutzer zum ersten Release, 120 Minuten."),
            IsWorkshop: true),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b0a",
            "project-kickoff",
            Planning,
            new("Project kickoff", "Goal, roles, risks and the first steps of a project, 90 minutes."),
            new("Projekt-Kickoff", "Ziel, Rollen, Risiken und die ersten Schritte eines Projekts, 90 Minuten."),
            IsWorkshop: true),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b0b",
            "postmortem",
            Retrospectives,
            new("Postmortem", "What happened, why, and what we change, without blame, 60 minutes."),
            new("Post-mortem", "Was geschah, warum, und was wir ändern, ohne Schuldzuweisung, 60 Minuten."),
            IsWorkshop: true),
        new("0b6f1c1e-5d3a-4f0e-9a51-6c1d2f3a4b0c",
            "architecture-workshop",
            Planning,
            new("Architecture workshop", "Context, quality goals, options and a decision, 90 minutes."),
            new("Architektur-Workshop", "Kontext, Qualitätsziele, Optionen und eine Entscheidung, 90 Minuten."),
            IsWorkshop: true),
    ];

    private static readonly IReadOnlyList<Template> English = Load(d => d.English, "Templates", "Templates.workshops.en");

    private static readonly IReadOnlyList<Template> German = Load(d => d.German, "Templates.de", "Templates.workshops.de");

    private static readonly Dictionary<Guid, string> Groups =
        Definitions.ToDictionary(d => Guid.Parse(d.Id), d => d.Group);

    /// <summary>
    /// All of them with their scenes, by name, in the language: <c>de</c> is German, everything else and null English.
    /// The instances are shared: nobody changes them.
    /// </summary>
    public static IReadOnlyList<Template> In(string? language) => language == "de" ? German : English;

    /// <summary>The built-in template with this id in the language (see <see cref="In"/>), or null.</summary>
    public static Template? Find(Guid id, string? language = null) => In(language).FirstOrDefault(t => t.Id == id);

    /// <summary>
    /// The group of the built-in template with this id: <c>basics</c>, <c>retrospectives</c> or <c>planning</c>; null for
    /// every other id, so for a user's own template.
    /// </summary>
    public static string? GroupOf(Guid id) => Groups.GetValueOrDefault(id);

    private static IReadOnlyList<Template> Load(Func<Definition, Texts> textsOf, string folder, string workshops) =>
    [
        .. Definitions
            .Select(d => Template.Create(Guid.Parse(d.Id),
                textsOf(d).Name,
                textsOf(d).Description,
                ReadScene($"{(d.IsWorkshop ? workshops : folder)}.{d.Resource}.excalidraw"),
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

    private sealed record Definition(
        string Id,
        string Resource,
        string Group,
        Texts English,
        Texts German,
        bool IsWorkshop = false);
}
