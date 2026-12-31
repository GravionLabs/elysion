using System.Net.Mime;

using Elysion.BusinessBackend.Api.Authorization;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Identity;
using Elysion.BusinessBackend.Api.Snapshots;
using Elysion.BusinessBackend.Api.Webhooks;

using Microsoft.AspNetCore.Mvc;
using Microsoft.Net.Http.Headers;

namespace Elysion.BusinessBackend.Api.Endpoints;

/// <summary>
/// Stores the Yjs state of a board for the realtime service (ADR 0011). Internal only: the edge does not
/// route <c>/internal</c>. A save has to name the version it is based on (<c>If-Match</c>, or
/// <c>If-None-Match: *</c> for the first save); when the stored version moved on meanwhile the answer is
/// <c>409</c> with the stored state, so the caller can merge it and save again.
/// </summary>
public static class BoardDocumentEndpoints
{
    /// <summary>Largest state accepted; the measured large board (3,500 elements) is 2.3 MB.</summary>
    public const int MaxStateBytes = 32 * 1024 * 1024;

    /// <summary>The realtime service sends <c>compaction</c> with the save of a compaction rebuild (ADR 0026, ADR 0032).</summary>
    public const string SaveReasonHeader = "X-Elysion-Save-Reason";

    public const string CompactionReason = "compaction";

    /// <summary>Optional: how many live elements the saved state has (the backend cannot decode Yjs).</summary>
    public const string ElementCountHeader = "X-Elysion-Element-Count";

    private const string OctetStream = MediaTypeNames.Application.Octet;

    public static IEndpointRouteBuilder MapBoardDocumentEndpoints(this IEndpointRouteBuilder routes)
    {
        // Only the realtime service's own token opens this (ADR 0017): the internal scheme, not a Keycloak token. `/internal`
        // is also not routed at the edge; the token is the second lock.
        var group = routes.MapGroup("/internal/boards/{boardId}/document")
            .WithTags("Board documents")
            .RequireAuthorization(InternalApiOptions.Policy);

        group.MapGet("", Get).WithName("GetBoardDocument");
        group.MapPut("", Put)
            .WithName("PutBoardDocument")
            .Accepts<byte[]>(OctetStream)
            .WithMetadata(new RequestSizeLimitAttribute(MaxStateBytes));
        group.MapDelete("", Delete).WithName("DeleteBoardDocument");

        // The public API reads the elements of a board from its stored state (ADR 0033, #852): anybody who may read the board,
        // as themselves; the BFF decodes the Yjs state. Read-only: writes go through the realtime service.
        routes.MapGet("/boards/{id:guid}/document", ReadForMember)
            .WithTags("Board documents")
            .WithName("ReadBoardDocument")
            .RequireAuthorization(BoardPolicies.Read);
        return routes;
    }

    /// <summary>The stored state of a board the caller may read: <c>200</c> with the bytes, or <c>204</c> when it was never saved.</summary>
    private static async Task<IResult> ReadForMember(Guid id,
        IBoardDocumentRepository documents,
        CancellationToken cancellationToken)
    {
        var document = await documents.FindAsync(id.ToString(), cancellationToken);
        return document is null ? TypedResults.NoContent() : new StateResult(document, StatusCodes.Status200OK);
    }

    private static async Task<IResult> Get(string boardId,
        IBoardDocumentRepository documents,
        CancellationToken cancellationToken)
    {
        if (!IsValidId(boardId))
            return TypedResults.BadRequest();
        var document = await documents.FindAsync(boardId, cancellationToken);
        return document is null ? TypedResults.NotFound() : new StateResult(document, StatusCodes.Status200OK);
    }

    private static async Task<IResult> Put(
        string boardId,
        HttpRequest request,
        IBoardDocumentRepository documents,
        IBoardRepository boards,
        BoardSnapshotService snapshots,
        IWebhookEvents webhooks,
        IUnitOfWork unitOfWork,
        TimeProvider time,
        CancellationToken cancellationToken)
    {
        if (!IsValidId(boardId))
            return TypedResults.BadRequest();
        if (request.ContentType?.StartsWith(OctetStream, StringComparison.OrdinalIgnoreCase) != true)
        {
            return TypedResults.StatusCode(StatusCodes.Status415UnsupportedMediaType);
        }

        // A document belongs to a board: a save for a board that was deleted (a room that still had it open) or never
        // existed is a 404 and not a new row (#778). Ids that are no UUID (the demo room `default`) have no board record.
        if (Guid.TryParse(boardId, out var id) && !await boards.ExistsAsync(id, cancellationToken))
        {
            return TypedResults.NotFound();
        }

        var ifMatch = request.Headers.IfMatch.ToString();
        var create = request.Headers.IfNoneMatch.ToString() == "*";
        long expected = 0;
        if (!create && !TryParseVersion(ifMatch, out expected))
        {
            return TypedResults.Problem(
                "Send If-Match with the version the state is based on, or If-None-Match: * for the first save.",
                statusCode: StatusCodes.Status428PreconditionRequired);
        }

        if (request.ContentLength > MaxStateBytes)
        {
            return TypedResults.StatusCode(StatusCodes.Status413PayloadTooLarge);
        }

        using var buffer = new MemoryStream();
        try
        {
            await request.Body.CopyToAsync(buffer, cancellationToken);
        }
        catch (BadHttpRequestException e) when (e.StatusCode == StatusCodes.Status413PayloadTooLarge)
        {
            // Over MaxStateBytes: a 413 the realtime service understands as "never", not a 500 it would retry for ever (#773).
            return TypedResults.StatusCode(StatusCodes.Status413PayloadTooLarge);
        }

        var state = buffer.ToArray();
        if (state.Length > MaxStateBytes)
        {
            return TypedResults.StatusCode(StatusCodes.Status413PayloadTooLarge);
        }

        // Automatic versions (ADR 0032): the state that is about to be overwritten is kept when the newest snapshot is an hour old
        // and the state changed, and always before a compaction rebuild. Nothing here may fail the save.
        var compaction = request.Headers[SaveReasonHeader].ToString() == CompactionReason;
        BoardDocument? previous = null;
        if (!create && Guid.TryParse(boardId, out var snapshotBoard)
                    && (compaction || await snapshots.IsAutomaticDueAsync(snapshotBoard, cancellationToken)))
        {
            previous = await documents.FindAsync(boardId, cancellationToken);
            if (previous is null || previous.Version != expected || previous.State.AsSpan().SequenceEqual(state))
            {
                previous = null;
            }
        }

        // board.content.changed (#853), at most once a minute per board: staged now, so that the save commits it (a refused save
        // drops it). A compaction rebuild changes nothing a person made, and an id that is no UUID has no board.
        if (!compaction && Guid.TryParse(boardId, out var changedBoard))
        {
            await webhooks.RaiseContentChangedAsync(changedBoard, create ? 1 : expected + 1, cancellationToken);
        }

        var result = await documents.SaveAsync(boardId,
            state,
            create ? null : expected,
            time.GetUtcNow(),
            cancellationToken);
        if (result.Status == DocumentSaveStatus.NotFound)
        {
            unitOfWork.DiscardChanges();
        }

        if (result.Status == DocumentSaveStatus.Saved && previous is not null)
        {
            int? elements = int.TryParse(request.Headers[ElementCountHeader].ToString(), out var count) && count >= 0
                ? count
                : null;
            await snapshots.TryCreateAutomaticAsync(Guid.Parse(boardId), previous.State, elements, cancellationToken);
        }

        return result switch
        {
            { Status: DocumentSaveStatus.Saved, Document: { } saved } => new SavedResult(saved.Version),
            { Status: DocumentSaveStatus.NotFound } => TypedResults.NotFound(),
            { Document: { } current } => new StateResult(current, StatusCodes.Status409Conflict),
            _ => TypedResults.StatusCode(StatusCodes.Status409Conflict),
        };
    }

    private static async Task<IResult> Delete(
        string boardId,
        IBoardDocumentRepository documents,
        IUnitOfWork unitOfWork,
        CancellationToken cancellationToken)
    {
        if (!IsValidId(boardId))
            return TypedResults.BadRequest();
        // A save at the same moment does not stop the deletion: it is tried again with the new version (#1232).
        await unitOfWork.RetryOnConflictAsync(async ct =>
                await documents.RemoveAsync(boardId, ct) ? await unitOfWork.SaveChangesAsync(ct) : 0,
            cancellationToken);
        return TypedResults.NoContent();
    }

    private static bool IsValidId(string boardId) => boardId.Length is >= 1 and <= BoardDocument.MaxBoardIdLength;

    private static string ETag(long version) => $"\"{version}\"";

    private static bool TryParseVersion(string header, out long version) =>
        long.TryParse(header.Trim().Trim('"'), out version) && version > 0;

    /// <summary>The state as the body with the version as its ETag, under a status of the caller's choice.</summary>
    private sealed class StateResult(BoardDocument document, int statusCode) : IResult
    {
        public async Task ExecuteAsync(HttpContext httpContext)
        {
            var response = httpContext.Response;
            response.StatusCode = statusCode;
            response.Headers.ETag = ETag(document.Version);
            response.ContentType = OctetStream;
            response.ContentLength = document.State.Length;
            await response.Body.WriteAsync(document.State, httpContext.RequestAborted);
        }
    }

    /// <summary>204 carrying the new version as the ETag.</summary>
    private sealed class SavedResult(long version) : IResult
    {
        public Task ExecuteAsync(HttpContext httpContext)
        {
            httpContext.Response.StatusCode = StatusCodes.Status204NoContent;
            httpContext.Response.Headers.ETag = ETag(version);
            return Task.CompletedTask;
        }
    }
}
