using Elysion.BusinessBackend.Api.Audit;
using Elysion.BusinessBackend.Api.Authorization;
using Elysion.BusinessBackend.Api.Boards;
using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Files;
using Elysion.BusinessBackend.Api.Identity;
using Elysion.BusinessBackend.Api.Quotas;
using Elysion.BusinessBackend.Api.Webhooks;

using Microsoft.AspNetCore.Http.Extensions;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Extensions.Options;

namespace Elysion.BusinessBackend.Api.Endpoints;

/// <summary>
/// Board CRUD behind the board policies (<see cref="BoardPolicies"/>): creating a board makes the caller its
/// Owner, the list holds only the caller's boards, reading needs a role, renaming needs Editor, deleting
/// needs Owner. A caller with no role on a board gets 404, not 403 (<see cref="BoardAuthorizationResultHandler"/>).
/// Reached through the BFF only.
/// </summary>
public static class BoardEndpoints
{
    public const int MaxNameLength = Board.MaxNameLength;

    public static IEndpointRouteBuilder MapBoardEndpoints(this IEndpointRouteBuilder routes)
    {
        var group = routes.MapGroup("/boards").WithTags("Boards");

        group.MapGet("", List).WithName("ListBoards");
        group.MapGet("/{id:guid}", Get).WithName("GetBoard").RequireAuthorization(BoardPolicies.Read);
        group.MapGet("/{id:guid}/membership/me", MyMembership)
            .WithName("GetMyMembership")
            .RequireAuthorization(BoardPolicies.Read);
        group.MapPost("", Create)
            .WithName("CreateBoard")
            .Accepts<CreateBoardRequest>("application/json")
            .RequireJsonContentType();
        group.MapPatch("/{id:guid}", Rename)
            .WithName("RenameBoard")
            .Accepts<RenameBoardRequest>("application/json")
            .RequireJsonContentType()
            .ProducesProblem(StatusCodes.Status412PreconditionFailed)
            .RequireAuthorization(BoardPolicies.Write);
        group.MapPost("/{id:guid}/duplicate", Duplicate)
            .WithName("DuplicateBoard")
            .RequireAuthorization(BoardPolicies.Read);
        group.MapDelete("/{id:guid}", Delete).WithName("DeleteBoard").RequireAuthorization(BoardPolicies.Administer);
        return routes;
    }

    /// <summary>
    /// The caller's boards, newest first; <c>?query=</c> keeps those whose name contains it. Each carries the caller's own
    /// state (#730) and when its content was last saved (<c>ContentUpdatedAt</c>, null when never).
    /// </summary>
    private static async Task<Ok<IReadOnlyList<BoardDto>>> List(IBoardRepository boards,
        IBoardUserStateRepository states,
        IBoardDocumentRepository documents,
        ICurrentUser user,
        string? query,
        CancellationToken cancellationToken)
    {
        var all = await boards.ListVisibleToAsync(user.Id, query, cancellationToken);
        var ids = all.Select(b => b.Id).ToList();
        var personal = await states.StatesAsync(user.Id, ids, cancellationToken);
        var saved = await documents.UpdatedAtsAsync(ids, cancellationToken);
        return TypedResults.Ok<IReadOnlyList<BoardDto>>(all
            .Select(board => BoardDto.From(board, personal.GetValueOrDefault(board.Id)) with
            {
                ContentUpdatedAt = saved.TryGetValue(board.Id, out var at) ? at : null,
            })
            .ToList());
    }

    private static async Task<Results<Ok<BoardDto>, NotFound>> Get(Guid id,
        IBoardRepository boards,
        IBoardUserStateRepository states,
        IBoardDocumentRepository documents,
        ICurrentUser user,
        CancellationToken cancellationToken)
    {
        var board = await boards.FindAsync(id, cancellationToken);
        if (board is null)
        {
            return TypedResults.NotFound();
        }

        var personal = await states.StatesAsync(user.Id, [id], cancellationToken);
        var saved = await documents.UpdatedAtsAsync([id], cancellationToken);
        return TypedResults.Ok(BoardDto.From(board, personal.GetValueOrDefault(id)) with
        {
            ContentUpdatedAt = saved.TryGetValue(id, out var at) ? at : null,
        });
    }

    /// <summary>
    /// The caller's role on the board in the route, for the BFF's WS token check (#120), and their user id, for the canvas
    /// to know the mentions of them (#1120). 404 for non-members.
    /// </summary>
    private static async Task<Results<Ok<MyMembershipDto>, NotFound>> MyMembership(
        Guid id,
        IBoardRepository boards,
        ICurrentUser user,
        CancellationToken cancellationToken)
    {
        var role = await boards.GetRoleAsync(id, user.Id, cancellationToken);
        return role is null
            ? TypedResults.NotFound()
            : TypedResults.Ok(new MyMembershipDto(id, role.Value.ToString(), user.Id));
    }

    /// <summary>
    /// A new board of the caller: empty, or with the content of a template, in a room if wanted (#1386). Without
    /// <c>templateId</c> the <c>language</c> has no effect.
    /// </summary>
    private static async Task<Results<Created<BoardDto>, ValidationProblem, ProblemHttpResult>> Create(
        CreateBoardRequest? request,
        HttpRequest http,
        BoardCreationService creation,
        IOptions<QuotaOptions> quotas,
        CancellationToken cancellationToken)
    {
        if (!Board.TryNormalizeName(request?.Name, out var name))
        {
            return InvalidName();
        }

        if (request!.Language is not (null or "en" or "de"))
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]>
            {
                ["language"] = ["The language must be en or de."],
            });
        }

        var result = await creation.CreateAsync(name,
            request.TemplateId,
            request.Language,
            request.RoomId,
            cancellationToken);
        switch (result.Status)
        {
            case BoardCreationStatus.Created:
                var board = result.Board!;
                // An absolute Location, as CreatedAtAction produced.
                var location = UriHelper.BuildAbsolute(http.Scheme, http.Host, http.PathBase, $"/boards/{board.Id}");
                return TypedResults.Created(location, BoardDto.From(board));
            case BoardCreationStatus.QuotaReached:
                return BoardQuotaReached(quotas.Value);
            case BoardCreationStatus.TemplateNotFound:
                return Refused("The template does not exist.", StatusCodes.Status404NotFound);
            case BoardCreationStatus.RoomNotFound:
                return Refused("The room does not exist.", StatusCodes.Status404NotFound);
            case BoardCreationStatus.RoomForbidden:
                return Refused("Your role in this room does not allow putting boards in it.",
                    StatusCodes.Status403Forbidden);
            case BoardCreationStatus.TemplateUnusable:
                return Refused(result.Detail!, StatusCodes.Status422UnprocessableEntity);
            case BoardCreationStatus.Unavailable:
            default:
                return Refused("The board could not be made from the template. Try again in a moment.",
                    StatusCodes.Status503ServiceUnavailable);
        }

        static ProblemHttpResult Refused(string detail, int status) =>
            TypedResults.Problem(detail, statusCode: status);
    }

    private static async Task<Results<Ok<BoardDto>, NotFound, ValidationProblem, ProblemHttpResult>> Rename(
        Guid id,
        RenameBoardRequest? request,
        IBoardRepository boards,
        IUnitOfWork unitOfWork,
        IWebhookEvents webhooks,
        CancellationToken cancellationToken)
    {
        if (!Board.TryNormalizeName(request?.Name, out var name))
        {
            return InvalidName();
        }

        if (request!.Expected is { } expected)
        {
            return await RenameExpectedAsync(id, name, expected, boards, unitOfWork, webhooks, cancellationToken);
        }

        var board = await boards.FindForUpdateAsync(id, cancellationToken);
        if (board is null)
        {
            return TypedResults.NotFound();
        }

        var previousName = board.Name;
        board.Name = name;
        if (previousName != name)
        {
            await webhooks.RaiseAsync(WebhookEventTypes.BoardRenamed,
                id,
                new { name, previousName },
                cancellationToken);
        }

        await unitOfWork.SaveChangesAsync(cancellationToken);
        return TypedResults.Ok(BoardDto.From(board));
    }

    /// <summary>
    /// A rename with a precondition: the check, the new name and the webhook event are one transaction. <c>412</c> when
    /// the board has another state at the moment of the write, <c>404</c> when it is gone.
    /// </summary>
    private static async Task<Results<Ok<BoardDto>, NotFound, ValidationProblem, ProblemHttpResult>>
        RenameExpectedAsync(
            Guid id,
            string name,
            ExpectedBoardState expected,
            IBoardRepository boards,
            IUnitOfWork unitOfWork,
            IWebhookEvents webhooks,
            CancellationToken cancellationToken)
    {
        var renamed = await unitOfWork.InTransactionAsync<Board?>(async ct =>
            {
                if (!await boards.TryRenameAsync(id, expected.Name, expected.RoomId, name, ct))
                {
                    return null;
                }

                if (expected.Name != name)
                {
                    await webhooks.RaiseAsync(WebhookEventTypes.BoardRenamed,
                        id,
                        new { name, previousName = expected.Name },
                        ct);
                    await unitOfWork.SaveChangesAsync(ct);
                }

                // Read before the commit: the answer is the state this rename made, not a later one.
                return await boards.FindAsync(id, ct);
            },
            cancellationToken);
        if (renamed is not null)
        {
            return TypedResults.Ok(BoardDto.From(renamed));
        }

        return await boards.ExistsAsync(id, cancellationToken)
            ? TypedResults.Problem("The board changed since it was read: read it again.",
                statusCode: StatusCodes.Status412PreconditionFailed)
            : TypedResults.NotFound();
    }

    /// <summary>
    /// A new board named "&lt;name&gt; (copy)" with a copy of the source's stored content (ADR 0011). The copy
    /// is what was last saved: changes still inside a room's save window are not in it yet.
    /// </summary>
    private static async Task<Results<Created<BoardDto>, NotFound, ProblemHttpResult>> Duplicate(
        Guid id,
        HttpRequest http,
        IBoardRepository boards,
        IOptions<QuotaOptions> quotas,
        IBoardDocumentRepository documents,
        IFileStore files,
        IUnitOfWork unitOfWork,
        ICurrentUser user,
        IWebhookEvents webhooks,
        TimeProvider time,
        CancellationToken cancellationToken)
    {
        var source = await boards.FindAsync(id, cancellationToken);
        if (source is null)
        {
            return TypedResults.NotFound();
        }

        if (await OwnedBoards.OverQuotaAsync(boards, quotas.Value, user, cancellationToken))
        {
            return BoardQuotaReached(quotas.Value);
        }

        var now = OwnedBoards.TruncateToMicroseconds(time.GetUtcNow());
        // The copy is the caller's own board, whoever owns the source.
        var copy = OwnedBoards.New(CopyName(source.Name), user, now);
        if (source.ThumbnailUpdatedAt is not null)
        {
            // The copy looks like the source until somebody edits it: its card gets the same picture.
            await using var picture = await files.GetAsync(FileTypes.ThumbnailKey(id), cancellationToken);
            if (picture is not null)
            {
                await files.PutAsync(FileTypes.ThumbnailKey(copy.Id),
                    picture.Content,
                    picture.ContentType,
                    cancellationToken);
                copy.ThumbnailUpdatedAt = now;
            }
        }

        boards.Add(copy);

        var document = await documents.FindAsync(id.ToString(), cancellationToken);
        if (document is not null)
        {
            documents.Add(new BoardDocument
            {
                BoardId = copy.Id.ToString(),
                State = (byte[])document.State.Clone(),
                Version = 1,
                UpdatedAt = now,
            });
        }

        await webhooks.RaiseAsync(WebhookEventTypes.BoardCreated,
            copy.Id,
            new { name = copy.Name, duplicatedFrom = id },
            cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        // The images the copy's document refers to (the files of the source, under the same ids).
        // After the commit the copy is completed even when the request is aborted: nothing would finish it later.
        await files.CopyPrefixAsync(FileTypes.Prefix(id), FileTypes.Prefix(copy.Id), CancellationToken.None);
        var location = UriHelper.BuildAbsolute(http.Scheme, http.Host, http.PathBase, $"/boards/{copy.Id}");
        return TypedResults.Created(location, BoardDto.From(copy));
    }

    /// <summary>"&lt;name&gt; (copy)", with the name cut short when the suffix would not fit the limit.</summary>
    internal static string CopyName(string name)
    {
        const string suffix = " (copy)";
        return name.Length + suffix.Length <= MaxNameLength
            ? name + suffix
            : name[..(MaxNameLength - suffix.Length)].TrimEnd() + suffix;
    }

    private static async Task<Results<NoContent, NotFound>> Delete(
        Guid id,
        IBoardRepository boards,
        IBoardDocumentRepository documents,
        IFileStore files,
        IUnitOfWork unitOfWork,
        IWebhookEvents webhooks,
        IAuditLog audit,
        CancellationToken cancellationToken)
    {
        // The realtime service may save the document at the same moment: the deletion wins, with the new version (#1232).
        var deleted = await unitOfWork.RetryOnConflictAsync(async ct =>
            {
                var board = await boards.FindForUpdateAsync(id, ct);
                if (board is null)
                {
                    return false;
                }

                boards.Remove(board);
                audit.Record(AuditActions.BoardDeleted, AuditActions.Board, id, new { name = board.Name });
                // The canvas content goes with the board (ADR 0011).
                await documents.RemoveAsync(id.ToString(), ct);
                // The board's own endpoints still hear this one; the worker removes them after it (WebhookEndpoint).
                await webhooks.RaiseAsync(WebhookEventTypes.BoardDeleted, id, new { name = board.Name }, ct);

                await unitOfWork.SaveChangesAsync(ct);
                return true;
            },
            cancellationToken);
        if (!deleted)
        {
            return TypedResults.NotFound();
        }

        // The files go with the board; they are only reachable through it. An aborted request does not stop this.
        await files.DeletePrefixAsync(FileTypes.Prefix(id), CancellationToken.None);
        await files.DeletePrefixAsync(FileTypes.ThumbnailKey(id), CancellationToken.None);
        await files.DeletePrefixAsync(FileTypes.SnapshotPrefix(id), CancellationToken.None);
        return TypedResults.NoContent();
    }

    internal static ProblemHttpResult BoardQuotaReached(QuotaOptions limits) =>
        TypedResults.Problem($"You own {limits.MaxBoards} boards, the most you may keep. Delete one to make another.",
            statusCode: StatusCodes.Status409Conflict,
            title: "Board quota reached");

    private static ValidationProblem InvalidName() =>
        TypedResults.ValidationProblem(new Dictionary<string, string[]>
        {
            ["name"] = [$"The name must be between 1 and {MaxNameLength} characters."],
        });
}
