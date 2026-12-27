namespace Elysion.BusinessBackend.Api.Entities;

/// <summary>
/// A stored file (image) of a board and whether the canvas uses it (ADR 0039). The bytes are in the object store; an
/// upload adds the row and the realtime service's reports keep <see cref="UnusedSince"/> up to date.
/// </summary>
public class BoardFile
{
    public Guid BoardId { get; set; }

    public required string FileId { get; set; }

    /// <summary>When a report first did not name the file, or null while it is used.</summary>
    public DateTimeOffset? UnusedSince { get; set; }
}
