using Elysion.BusinessBackend.Api.Identity;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Webhooks;

using Microsoft.AspNetCore.Http.HttpResults;

namespace Elysion.BusinessBackend.Api.Endpoints;

/// <summary>
/// The realtime service reports the changes of a board's comments here (ADR 0033, #963): the backend stores the board as a Yjs
/// state it cannot decode, so the realtime service compares the comments of a save with those of the previous save and sends what
/// changed. The events go into the webhook outbox like every other. Internal only (the service token); never the text of a comment.
/// </summary>
public static class BoardCommentEventEndpoints
{
    /// <summary>The most events one call carries: a save changes a handful of comments, not hundreds.</summary>
    public const int MaxEvents = 500;

    private static readonly HashSet<string> Types =
    [
        WebhookEventTypes.CommentCreated, WebhookEventTypes.CommentUpdated, WebhookEventTypes.CommentDeleted,
        WebhookEventTypes.CommentResolved,
    ];

    public static IEndpointRouteBuilder MapBoardCommentEventEndpoints(this IEndpointRouteBuilder routes)
    {
        routes.MapPost("/internal/boards/{boardId:guid}/comment-events", Report)
            .WithTags("Board documents")
            .WithName("ReportBoardCommentEvents")
            .Accepts<CommentEventsRequest>("application/json")
            .RequireAuthorization(InternalApiOptions.Policy);
        return routes;
    }

    private static async Task<IResult> Report(Guid boardId,
        CommentEventsRequest request,
        IWebhookEvents webhooks,
        IUnitOfWork unitOfWork,
        CancellationToken cancellationToken)
    {
        if (request.Events is not { Count: > 0 and <= MaxEvents } events || events.Any(e => !IsValid(e)))
        {
            return TypedResults.BadRequest();
        }

        foreach (var e in events)
        {
            await webhooks.RaiseAsync(e.Type!,
                boardId,
                new { threadId = e.ThreadId, commentId = e.CommentId, authorId = e.AuthorId, at = e.At },
                cancellationToken);
        }

        await unitOfWork.SaveChangesAsync(cancellationToken);
        return TypedResults.NoContent();
    }

    private static bool IsValid(CommentEventRequest e) =>
        e.Type is not null && Types.Contains(e.Type)
                           && !string.IsNullOrWhiteSpace(e.ThreadId) && e.ThreadId.Length <= 128
                           && !string.IsNullOrWhiteSpace(e.CommentId) && e.CommentId.Length <= 128
                           && !string.IsNullOrWhiteSpace(e.AuthorId) && e.AuthorId.Length <= 256;

    public sealed record CommentEventsRequest(IReadOnlyList<CommentEventRequest>? Events);

    /// <param name="Type">One of the <c>comment.*</c> events.</param>
    /// <param name="ThreadId">The thread the message belongs to.</param>
    /// <param name="CommentId">The message (for <c>comment.resolved</c>: the first message of the thread, which is the comment).</param>
    /// <param name="AuthorId">The person who wrote it (for <c>comment.resolved</c>: who resolved the thread).</param>
    /// <param name="At">When the change was made, as the clients recorded it.</param>
    public sealed record CommentEventRequest(
        string? Type,
        string? ThreadId,
        string? CommentId,
        string? AuthorId,
        DateTimeOffset At);
}
