using Elysion.BusinessBackend.Api.Audit;
using Elysion.BusinessBackend.Api.Authorization;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Elements;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Identity;
using Elysion.BusinessBackend.Api.Quotas;
using Elysion.BusinessBackend.Api.Webhooks;

using Microsoft.Extensions.Options;

namespace Elysion.BusinessBackend.Api.Boards;

/// <summary>What <see cref="BoardCreationService.CreateAsync"/> did. Every status but the first leaves no board.</summary>
public enum BoardCreationStatus
{
    Created,

    /// <summary>No such template, or not one the caller can see.</summary>
    TemplateNotFound,

    /// <summary>No such room, or the caller has no role in it.</summary>
    RoomNotFound,

    /// <summary>The caller's role in the room does not allow putting boards in it.</summary>
    RoomForbidden,

    QuotaReached,

    /// <summary>The template cannot be put on a board: <see cref="BoardCreationResult.Detail"/> says why.</summary>
    TemplateUnusable,

    /// <summary>The content could not be written; the board was taken back.</summary>
    Unavailable,
}

public sealed record BoardCreationResult(BoardCreationStatus Status, Board? Board = null, string? Detail = null);

/// <summary>
/// Makes a board: empty, or from a template, in a room if wanted (#1386). The content of a template is written by the realtime
/// service, which stores it through this service, so the board has to exist first. Until the content is stored the board is
/// outside the room and nobody is told of it; only then it goes into the room, with its audit entry and
/// <c>board.created</c>, in one commit. When anything goes wrong before that, the board of this call is removed again.
/// </summary>
public sealed partial class BoardCreationService(
    IBoardRepository boards,
    IBoardDocumentRepository documents,
    ITemplateRepository templates,
    IRoomRepository rooms,
    IRealtimeElementWriter writer,
    IWebhookEvents webhooks,
    IAuditLog audit,
    IUnitOfWork unitOfWork,
    ICurrentUser user,
    IOptions<QuotaOptions> quotas,
    TimeProvider time,
    ILogger<BoardCreationService> logger)
{
    /// <param name="name">A name that <see cref="Board.TryNormalizeName"/> accepted.</param>
    /// <param name="language">The language of a built-in template (<see cref="BuiltInTemplates.In"/>).</param>
    public async Task<BoardCreationResult> CreateAsync(string name,
        Guid? templateId,
        string? language,
        Guid? roomId,
        CancellationToken cancellationToken)
    {
        Template? template = null;
        if (templateId is { } wanted)
        {
            template = await templates.FindVisibleAsync(wanted, user.Id, language, cancellationToken);
            if (template is null)
            {
                return new(BoardCreationStatus.TemplateNotFound);
            }
        }

        Room? room = null;
        if (roomId is { } target)
        {
            var role = await rooms.GetRoleAsync(target, user.Id, cancellationToken);
            room = role is null ? null : await rooms.FindAsync(target, cancellationToken);
            if (room is null)
            {
                return new(BoardCreationStatus.RoomNotFound);
            }

            if (!RoomPolicies.AllowsPuttingBoards(role!.Value))
            {
                return new(BoardCreationStatus.RoomForbidden);
            }
        }

        TemplateContent? content = null;
        if (template is not null && !TemplateContent.TryRead(template.Scene, out content, out var refusal))
        {
            return new(BoardCreationStatus.TemplateUnusable, Detail: refusal);
        }

        if (await OwnedBoards.OverQuotaAsync(boards, quotas.Value, user, cancellationToken))
        {
            return new(BoardCreationStatus.QuotaReached);
        }

        var board = OwnedBoards.New(name, user, OwnedBoards.TruncateToMicroseconds(time.GetUtcNow()));
        boards.Add(board);
        if (content is null)
        {
            await CompleteAsync(board, room, cancellationToken);
            return new(BoardCreationStatus.Created, board);
        }

        return await FillAsync(board, content, room, cancellationToken);
    }

    /// <summary>Stores the board, has its content written and completes it, or takes it back.</summary>
    private async Task<BoardCreationResult> FillAsync(Board board,
        TemplateContent content,
        Room? room,
        CancellationToken cancellationToken)
    {
        RealtimeElementWriteResult written;
        try
        {
            await unitOfWork.SaveChangesAsync(cancellationToken);
            written = await writer.WriteAsync(board.Id,
                ElementWriteMode.Replace,
                content.Elements,
                content.Agenda,
                cancellationToken);
            if (written is { Status: RealtimeElementWriteStatus.Written, Stored: true })
            {
                // The board is whole now: a caller who hangs up does not undo it any more.
                await CompleteAsync(board, room, CancellationToken.None);
                return new(BoardCreationStatus.Created, board);
            }
        }
        catch (Exception e)
        {
            await TakeBackAsync(board.Id);
            if (e is OperationCanceledException && cancellationToken.IsCancellationRequested)
            {
                throw;
            }

            NotCompleted(logger, e, board.Id);
            return new(BoardCreationStatus.Unavailable);
        }

        await TakeBackAsync(board.Id);
        return written.Status is RealtimeElementWriteStatus.Invalid or RealtimeElementWriteStatus.OverLimit
            ? new(BoardCreationStatus.TemplateUnusable,
                Detail: written.Detail ?? "The template cannot be put on a board through the API.")
            : new(BoardCreationStatus.Unavailable);
    }

    /// <summary>Puts the board in its room and tells of it, in one commit (with the board itself when it is not stored yet).</summary>
    private async Task CompleteAsync(Board board, Room? room, CancellationToken cancellationToken)
    {
        if (room is not null)
        {
            board.RoomId = room.Id;
            audit.Record(AuditActions.BoardMoved,
                AuditActions.Board,
                board.Id,
                new
                {
                    fromRoomId = (Guid?)null,
                    fromRoomName = (string?)null,
                    toRoomId = room.Id,
                    toRoomName = room.Name,
                });
        }

        await webhooks.RaiseAsync(WebhookEventTypes.BoardCreated,
            board.Id,
            new { name = board.Name },
            cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
    }

    /// <summary>
    /// Removes the board this call made, with what was stored of its content, also when the caller is gone. No event and no audit
    /// entry: nobody was told of the board. A save of the realtime service that comes later finds no board and is refused.
    /// </summary>
    private async Task TakeBackAsync(Guid id)
    {
        try
        {
            unitOfWork.DiscardChanges();
            await unitOfWork.RetryOnConflictAsync(async ct =>
                {
                    if (await boards.FindForUpdateAsync(id, ct) is { } board)
                    {
                        boards.Remove(board);
                    }

                    await documents.RemoveAsync(id.ToString(), ct);
                    return await unitOfWork.SaveChangesAsync(ct);
                },
                CancellationToken.None);
        }
        catch (Exception e)
        {
            NotTakenBack(logger, e, id);
        }
    }

    [LoggerMessage(Level = LogLevel.Warning, Message = "Board {BoardId} could not be made from its template.")]
    private static partial void NotCompleted(ILogger logger, Exception exception, Guid boardId);

    [LoggerMessage(Level = LogLevel.Error,
        Message = "Board {BoardId} has no content of its template and could not be removed: delete it.")]
    private static partial void NotTakenBack(ILogger logger, Exception exception, Guid boardId);
}
