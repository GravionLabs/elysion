using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Identity;

using Microsoft.AspNetCore.Http.HttpResults;

namespace Elysion.BusinessBackend.Api.Endpoints;

/// <summary>
/// Tells the realtime service what role people have on a board <em>now</em> (#772). A WS token carries the role at
/// the moment it was issued; an open socket outlives it, so the realtime service asks again while the socket is open
/// and closes or lowers it when the answer changed. Internal only, like the document API (ADR 0017): the edge does not
/// route <c>/internal</c> and the token is the realtime service's own.
/// </summary>
public static class BoardAccessEndpoints
{
    public static IEndpointRouteBuilder MapBoardAccessEndpoints(this IEndpointRouteBuilder routes)
    {
        routes.MapGet("/internal/boards/{boardId}/access", Get)
            .WithTags("Board documents")
            .WithName("GetBoardAccess")
            .RequireAuthorization(InternalApiOptions.Policy);
        routes.MapPost("/internal/boards/{boardId}/access", GetMany)
            .WithTags("Board documents")
            .WithName("GetBoardAccessOfSubjects")
            .RequireJsonContentType()
            .RequireAuthorization(InternalApiOptions.Policy);
        return routes;
    }

    /// <summary>
    /// The role of the person with the identity-provider subject <paramref name="sub"/>: 200 with the role, or 404 when
    /// the board does not exist, the person is unknown or deactivated or has no role on it (they look the same, as everywhere).
    /// The realtime service of today asks with <see cref="GetMany"/>; this stays while an older one may still run beside it.
    /// </summary>
    private static async Task<Results<Ok<MembershipDto>, NotFound>> Get(
        string boardId,
        string? sub,
        IBoardRepository boards,
        IUserRepository users,
        CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(boardId, out var id) || id == Guid.Empty || string.IsNullOrWhiteSpace(sub))
        {
            return TypedResults.NotFound();
        }

        var user = await users.FindBySubjectAsync(sub, cancellationToken);
        if (user is null || user.IsDeactivated)
        {
            // A deactivated person has no role (#668): the realtime service closes their open sockets at its next check.
            return TypedResults.NotFound();
        }

        var role = await boards.GetRoleAsync(id, user.Id, cancellationToken);
        return role is null ? TypedResults.NotFound() : TypedResults.Ok(new MembershipDto(id, role.Value.ToString()));
    }

    /// <summary>
    /// The roles of several people in one call (#1090): 200 that names every subject asked about, with the role or with
    /// <c>null</c> where <see cref="Get"/> answers 404. A board that does not exist gives <c>null</c> for each, never a 404: the
    /// caller takes that for a backend without this route.
    /// </summary>
    private static async Task<Results<Ok<BoardAccessResponse>, ValidationProblem>> GetMany(
        string boardId,
        BoardAccessRequest? request,
        IBoardRepository boards,
        CancellationToken cancellationToken)
    {
        // A null entry is refused, not dropped: the answer could not name it.
        if (request?.Subjects is not { } asked || asked.Any(subject => subject is null))
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]>
            {
                ["subjects"] = ["A list of subjects without null is required."]
            });
        }

        string[] subjects = [.. asked.OfType<string>().Distinct(StringComparer.Ordinal)];
        var roles = Guid.TryParse(boardId, out var id) && id != Guid.Empty && subjects.Length > 0
            ? await boards.GetRolesBySubjectAsync(id, subjects, cancellationToken)
            : new Dictionary<string, BoardRole>();
        return TypedResults.Ok(new BoardAccessResponse(
        [
            .. subjects.Select(subject =>
                new SubjectRoleDto(subject, roles.TryGetValue(subject, out var role) ? role.ToString() : null))
        ]));
    }
}
