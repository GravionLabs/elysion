using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Files;
using Elysion.BusinessBackend.Api.Identity;

namespace Elysion.BusinessBackend.Api.Endpoints;

/// <summary>
/// The realtime service reports here which files the live image elements of a board use (ADR 0039): the backend cannot
/// decode the document. The report only changes what the limit of files counts; it deletes nothing. Internal only (the
/// service token).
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
        return routes;
    }

    private static async Task<IResult> Report(Guid boardId,
        FileReferencesRequest request,
        IBoardRepository boards,
        IBoardFileRepository files,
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
            cancellationToken);
        return TypedResults.NoContent();
    }
}
