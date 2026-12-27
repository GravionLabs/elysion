namespace Elysion.BusinessBackend.Api.Contracts;

/// <summary>The files a board's canvas uses (ADR 0039).</summary>
/// <param name="Version">The version of the stored document the list was read from.</param>
/// <param name="FileIds">The <c>fileId</c> of every image element that is not deleted.</param>
/// <param name="ListedFileIds">The ids the <c>files</c> map of that document lists; null when the sender does not say.</param>
public sealed record FileReferencesRequest(
    long Version,
    IReadOnlyList<string?>? FileIds,
    IReadOnlyList<string?>? ListedFileIds = null);

/// <summary>The answer to a report of a board's files.</summary>
/// <param name="SnapshotsWithoutFileList">Up to five versions of the board whose list of files is unknown.</param>
/// <param name="RemovableFileIds">
/// Entries of the <c>files</c> map whose file may be deleted or is not stored: the realtime service removes them.
/// </param>
public sealed record FileReferencesResponse(
    IReadOnlyList<Guid> SnapshotsWithoutFileList,
    IReadOnlyList<string> RemovableFileIds);

/// <summary>The files a kept version of a board uses (ADR 0039).</summary>
/// <param name="FileIds">The <c>fileId</c> of every image element of the version that is not deleted.</param>
public sealed record SnapshotFileReferencesRequest(IReadOnlyList<string?>? FileIds);
