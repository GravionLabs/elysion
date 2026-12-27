namespace Elysion.BusinessBackend.Api.Data.Repositories;

/// <summary>
/// Which stored files of a board are used (ADR 0039). The writes commit themselves, to recover from a concurrent upload
/// or report.
/// </summary>
public interface IBoardFileRepository
{
    /// <summary>How many files of the board are used, or null when the board has no report yet.</summary>
    Task<int?> CountUsedAsync(Guid boardId, CancellationToken cancellationToken);

    Task<bool> HasReportAsync(Guid boardId, CancellationToken cancellationToken);

    /// <summary>Adds the file's row as used, or marks the row that is there as used.</summary>
    Task MarkUsedAsync(Guid boardId, string fileId, CancellationToken cancellationToken);

    /// <summary>
    /// Stores the report and its version in one transaction. A version that is not above the last one changes nothing.
    /// </summary>
    /// <param name="used">The ids the canvas uses; one without a row and not in <paramref name="stored"/> is ignored.</param>
    /// <param name="stored">Files of the object store that may lack a row; each gets one.</param>
    /// <param name="now">Since when a file that is newly unused is so.</param>
    Task ApplyReportAsync(Guid boardId,
        long version,
        IReadOnlyCollection<string> used,
        IReadOnlyCollection<string> stored,
        DateTimeOffset now,
        CancellationToken cancellationToken);
}
