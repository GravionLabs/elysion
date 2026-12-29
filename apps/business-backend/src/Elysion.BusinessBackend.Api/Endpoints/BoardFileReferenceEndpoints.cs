using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Files;
using Elysion.BusinessBackend.Api.Identity;

using Microsoft.EntityFrameworkCore;

namespace Elysion.BusinessBackend.Api.Endpoints;

/// <summary>
/// The realtime service reports here which files the live image elements of a board and of its kept versions use
/// (ADR 0039): the backend cannot decode a document. A report of the board changes what the limit of files counts and which
/// files <see cref="BoardFileCleanupService"/> removes later; its answer asks for the versions whose list is unknown and
/// names the entries of the <c>files</c> map that may go. Internal only (the service token).
/// </summary>
public static class BoardFileReferenceEndpoints
{
    public static IEndpointRouteBuilder MapBoardFileReferenceEndpoints(this IEndpointRouteBuilder routes)
    {
        routes.MapPut("/internal/boards/{boardId:guid}/file-references", Report)
            .WithTags("Board documents")
            .WithName("ReportBoardFileReferences")
            .Accepts<FileReferencesRequest>("application/json")
            .RequireAuthorization(InternalApiOptions.Policy);
        routes.MapPut("/internal/boards/{boardId:guid}/snapshots/{snapshotId:guid}/file-references", ReportSnapshot)
            .WithTags("Board snapshots")
            .WithName("ReportBoardSnapshotFileReferences")
            .Accepts<SnapshotFileReferencesRequest>("application/json")
            .RequireAuthorization(InternalApiOptions.Policy);
        return routes;
    }

    private static async Task<IResult> Report(Guid boardId,
        FileReferencesRequest request,
        IBoardRepository boards,
        IBoardFileRepository files,
        IBoardSnapshotRepository snapshots,
        IFileStore store,
        TimeProvider time,
        CancellationToken cancellationToken)
    {
        if (request is not { Version: > 0, FileIds: { } fileIds })
        {
            return TypedResults.BadRequest();
        }

        if (!await boards.ExistsAsync(boardId, cancellationToken))
        {
            return TypedResults.NotFound();
        }

        // The files stored before there were rows (or copied with the board) get theirs with the first report.
        IReadOnlyCollection<string> stored = [];
        if (!await files.HasReportAsync(boardId, cancellationToken))
        {
            var prefix = FileTypes.Prefix(boardId);
            stored = [.. (await store.ListAsync(prefix, cancellationToken)).Select(key => key[prefix.Length..])];
        }

        await files.ApplyReportAsync(boardId,
            request.Version,
            [.. fileIds.OfType<string>()],
            stored,
            time.GetUtcNow(),
            cancellationToken,
            request.ListedFileIds is { } listed ? [.. listed.OfType<string>()] : null);
        var unknown = await snapshots.IdsWithoutFileListAsync(boardId, cancellationToken);
        var expired = await files.FindExpiredAsync(boardId,
            time.GetUtcNow() - BoardFileCleanupService.UnusedRetention,
            cancellationToken);
        return TypedResults.Ok(new FileReferencesResponse(Pick(unknown, request.Version), expired.Listed));
    }

    private const int VersionsPerAnswer = 5;

    /// <summary>
    /// The window moves with the document's version, so versions that can never be read do not keep the others from being
    /// named.
    /// </summary>
    private static IReadOnlyList<Guid> Pick(IReadOnlyList<Guid> unknown, long version)
    {
        if (unknown.Count <= VersionsPerAnswer)
        {
            return unknown;
        }

        var start = (int)(version % unknown.Count * VersionsPerAnswer % unknown.Count);
        return [.. Enumerable.Range(start, VersionsPerAnswer).Select(i => unknown[i % unknown.Count])];
    }

    private static async Task<IResult> ReportSnapshot(Guid boardId,
        Guid snapshotId,
        SnapshotFileReferencesRequest request,
        IBoardSnapshotRepository snapshots,
        IUnitOfWork unitOfWork,
        CancellationToken cancellationToken)
    {
        // A null entry is refused, not dropped: a shorter list than the version's would be wrong.
        if (request is not { FileIds: { } fileIds } || fileIds.Any(string.IsNullOrEmpty))
        {
            return TypedResults.BadRequest();
        }

        var snapshot = await snapshots.FindForUpdateAsync(boardId, snapshotId, cancellationToken);
        if (snapshot is null)
        {
            return TypedResults.NotFound();
        }

        // A version never changes: a list that is known stays.
        if (snapshot.FileIds is null)
        {
            snapshot.FileIds = [.. fileIds.OfType<string>().Distinct(StringComparer.Ordinal)];
            try
            {
                await unitOfWork.SaveChangesAsync(cancellationToken);
            }
            catch (DbUpdateConcurrencyException)
            {
                return TypedResults.NotFound(); // deleted meanwhile
            }
        }

        return TypedResults.NoContent();
    }
}
