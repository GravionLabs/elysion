using System.Text.Json;

using Elysion.BusinessBackend.Api.Authorization;
using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Elements;

namespace Elysion.BusinessBackend.Api.Endpoints;

/// <summary>
/// Writes the elements of a board for the public API (#961, ADR 0033). Editors and owners: a viewer is refused (403) like a
/// viewer's edit in the browser, a board the caller does not see is 404. The backend cannot decode the board (a Yjs state), so the
/// realtime service merges the elements into the live document, as it does with a restore (ADR 0032), checks them and the limits
/// of a client (ADR 0026), and stores the board; that save raises <c>board.content.changed</c> like any edit.
/// </summary>
public static class BoardElementEndpoints
{
    public static IEndpointRouteBuilder MapBoardElementEndpoints(this IEndpointRouteBuilder routes)
    {
        var group = routes.MapGroup("/boards/{id:guid}/elements").WithTags("Board elements");

        group.MapPut("", Replace)
            .WithName("ReplaceBoardElements")
            .Accepts<WriteElementsRequest>("application/json")
            .RequireJsonContentType()
            .RequireAuthorization(BoardPolicies.Write);
        group.MapPatch("", Merge)
            .WithName("MergeBoardElements")
            .Accepts<WriteElementsRequest>("application/json")
            .RequireJsonContentType()
            .RequireAuthorization(BoardPolicies.Write);
        return routes;
    }

    /// <summary><c>PUT</c>: the board gets exactly these elements; every live element the body lacks is deleted.</summary>
    private static Task<IResult> Replace(Guid id,
        JsonElement body,
        IRealtimeElementWriter writer,
        CancellationToken cancellationToken) =>
        WriteAsync(id, ElementWriteMode.Replace, body, writer, cancellationToken);

    /// <summary><c>PATCH</c>: these elements are added or changed field by field; <c>isDeleted: true</c> deletes one.</summary>
    private static Task<IResult> Merge(Guid id,
        JsonElement body,
        IRealtimeElementWriter writer,
        CancellationToken cancellationToken) =>
        WriteAsync(id, ElementWriteMode.Merge, body, writer, cancellationToken);

    private static async Task<IResult> WriteAsync(Guid id,
        string mode,
        JsonElement body,
        IRealtimeElementWriter writer,
        CancellationToken cancellationToken)
    {
        if (body.ValueKind != JsonValueKind.Object
            || !body.TryGetProperty("elements", out var elements)
            || elements.ValueKind != JsonValueKind.Array)
        {
            return Invalid("The body needs elements, a list of Excalidraw elements.");
        }

        var result = await writer.WriteAsync(id, mode, elements, agenda: null, cancellationToken);
        return result.Status switch
        {
            RealtimeElementWriteStatus.Written => TypedResults.Ok(new WriteElementsResponse(result.Changed,
                result.Deleted)),
            RealtimeElementWriteStatus.Invalid => Invalid(result.Detail ?? "An element is not valid."),
            RealtimeElementWriteStatus.OverLimit => TypedResults.Problem(
                result.Detail ?? "The change is over a limit of the board.",
                statusCode: StatusCodes.Status422UnprocessableEntity),
            _ => TypedResults.Problem("The elements could not be written. Try again in a moment.",
                statusCode: StatusCodes.Status503ServiceUnavailable),
        };
    }

    private static Microsoft.AspNetCore.Http.HttpResults.ValidationProblem Invalid(string message) =>
        TypedResults.ValidationProblem(new Dictionary<string, string[]> { ["elements"] = [message] });
}
