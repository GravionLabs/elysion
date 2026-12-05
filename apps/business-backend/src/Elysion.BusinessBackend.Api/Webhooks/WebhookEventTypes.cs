namespace Elysion.BusinessBackend.Api.Webhooks;

/// <summary>
/// The events a webhook can receive (ADR 0033, #853). The backend stores a board as a Yjs state it cannot decode, so it cannot see
/// a comment: the realtime service decodes the document, compares the comments of a save with the previous save and reports the
/// changes to the internal API (#963), which raises the <c>comment.*</c> events.
/// </summary>
public static class WebhookEventTypes
{
    public const string BoardCreated = "board.created";
    public const string BoardRenamed = "board.renamed";
    public const string BoardDeleted = "board.deleted";

    /// <summary>The content changed: sent from the realtime service's saves, at most once a minute per board.</summary>
    public const string BoardContentChanged = "board.content.changed";

    public const string MemberAdded = "member.added";
    public const string MemberRemoved = "member.removed";
    public const string MemberRoleChanged = "member.role_changed";

    /// <summary>A person saved a version ("Save version"); automatic and "Before restore" versions send nothing.</summary>
    public const string SnapshotCreated = "snapshot.created";

    /// <summary>A message was added to a comment thread (a new thread or a reply).</summary>
    public const string CommentCreated = "comment.created";

    /// <summary>The text of a message changed.</summary>
    public const string CommentUpdated = "comment.updated";

    /// <summary>A message was deleted (the thread goes with its last one).</summary>
    public const string CommentDeleted = "comment.deleted";

    /// <summary>A comment thread was marked resolved (opening it again sends nothing).</summary>
    public const string CommentResolved = "comment.resolved";

    /// <summary>The "Send test event" button: sent to the one endpoint, never subscribed to.</summary>
    public const string Test = "webhook.test";

    /// <summary>Every event an endpoint can subscribe to, in the order they are stored and listed.</summary>
    public static readonly IReadOnlyList<string> All =
    [
        BoardCreated, BoardRenamed, BoardDeleted, BoardContentChanged, MemberAdded, MemberRemoved, MemberRoleChanged,
        SnapshotCreated, CommentCreated, CommentUpdated, CommentDeleted, CommentResolved,
    ];

    public static bool IsKnown(string type) => All.Contains(type, StringComparer.Ordinal);

    /// <summary>The known events of a space-separated list, in the order of <see cref="All"/>, each once; empty means all.</summary>
    public static IReadOnlyList<string> Parse(string? events)
    {
        if (string.IsNullOrWhiteSpace(events))
        {
            return [];
        }

        var given = events.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        return All.Where(type => given.Contains(type, StringComparer.Ordinal)).ToList();
    }

    public static string Format(IEnumerable<string> events) => string.Join(' ', Parse(string.Join(' ', events)));
}
