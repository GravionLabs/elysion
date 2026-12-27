namespace Elysion.BusinessBackend.Api.Entities;

/// <summary>
/// The last report of the files a board's canvas uses (ADR 0039). A board without a row has never been reported.
/// </summary>
public class BoardFileReport
{
    public Guid BoardId { get; set; }

    /// <summary>The version of the stored document the report was made from.</summary>
    public long Version { get; set; }
}
