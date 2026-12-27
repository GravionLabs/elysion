namespace Elysion.BusinessBackend.Api.Contracts;

/// <summary>The files a board's canvas uses (ADR 0039).</summary>
/// <param name="Version">The version of the stored document the list was read from.</param>
/// <param name="FileIds">The <c>fileId</c> of every image element that is not deleted.</param>
public sealed record FileReferencesRequest(long Version, IReadOnlyList<string?>? FileIds);

/// <summary>The answer to a report of a board's files.</summary>
/// <param name="SnapshotsWithoutFileList">Up to five versions of the board whose list of files is unknown.</param>
public sealed record FileReferencesResponse(IReadOnlyList<Guid> SnapshotsWithoutFileList);

/// <summary>The files a kept version of a board uses (ADR 0039).</summary>
/// <param name="FileIds">The <c>fileId</c> of every image element of the version that is not deleted.</param>
public sealed record SnapshotFileReferencesRequest(IReadOnlyList<string?>? FileIds);
