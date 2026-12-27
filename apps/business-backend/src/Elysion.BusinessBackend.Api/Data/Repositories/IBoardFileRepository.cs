namespace Elysion.BusinessBackend.Api.Data.Repositories;

/// <summary>
/// The files of a board that were unused for long enough and that no kept version refers to, split by whether the
/// <c>files</c> map of the last report lists them.
/// </summary>
/// <param name="Listed">Their entry has to go before the file may; also the listed ids that have no stored file.</param>
/// <param name="Unlisted">May be deleted; empty while the last report is not of the stored document's version.</param>
public sealed record ExpiredBoardFiles(IReadOnlyList<string> Listed, IReadOnlyList<string> Unlisted)
{
    public static readonly ExpiredBoardFiles None = new([], []);
}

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

    /// <summary>Marks the file's row as used when it has one. Waits for a removal of that row that is under way.</summary>
    Task MarkUsedIfPresentAsync(Guid boardId, string fileId, CancellationToken cancellationToken);

    /// <summary>Removes the file's row when there is one: its object is not stored.</summary>
    Task ForgetAsync(Guid boardId, string fileId, CancellationToken cancellationToken);

    /// <summary>The boards that have a file unused since <paramref name="cutoff"/> or before.</summary>
    Task<IReadOnlyList<Guid>> BoardsWithFilesUnusedSinceAsync(DateTimeOffset cutoff,
        CancellationToken cancellationToken);

    /// <summary>
    /// The files unused since <paramref name="cutoff"/> or before that no kept version refers to. None while the board has
    /// no report that lists its <c>files</c> map, or while the list of any kept version is unknown; then only the listed ids
    /// without a row are named.
    /// </summary>
    Task<ExpiredBoardFiles> FindExpiredAsync(Guid boardId, DateTimeOffset cutoff, CancellationToken cancellationToken);

    /// <summary>
    /// Removes the row when the file is still among the unlisted ones of <see cref="FindExpiredAsync"/> and nobody marked it
    /// used meanwhile. In a transaction of the caller the row stays locked until that ends.
    /// </summary>
    Task<bool> RemoveExpiredAsync(Guid boardId,
        string fileId,
        DateTimeOffset cutoff,
        CancellationToken cancellationToken);

    /// <summary>
    /// Stores the report and its version in one transaction. A version that is not above the last one changes nothing.
    /// </summary>
    /// <param name="used">The ids the canvas uses; one without a row and not in <paramref name="stored"/> is ignored.</param>
    /// <param name="stored">Files of the object store that may lack a row; each gets one.</param>
    /// <param name="now">Since when a file that is newly unused is so.</param>
    /// <param name="listed">
    /// The ids of the <c>files</c> map; null when unknown. A repeated version only adds a list that is still unknown.
    /// </param>
    Task ApplyReportAsync(Guid boardId,
        long version,
        IReadOnlyCollection<string> used,
        IReadOnlyCollection<string> stored,
        DateTimeOffset now,
        CancellationToken cancellationToken,
        IReadOnlyCollection<string>? listed = null);
}
