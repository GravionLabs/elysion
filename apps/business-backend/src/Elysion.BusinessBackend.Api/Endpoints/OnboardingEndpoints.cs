using Elysion.BusinessBackend.Api.Authorization;
using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Identity;
using Elysion.BusinessBackend.Api.Onboarding;
using Elysion.BusinessBackend.Api.Quotas;
using Elysion.BusinessBackend.Api.Webhooks;

using Microsoft.AspNetCore.Http.Extensions;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Extensions.Options;

namespace Elysion.BusinessBackend.Api.Endpoints;

/// <summary>
/// The first run (#960): the sample board "Welcome to Elysion", made once per person, and the template its canvas starts with.
/// The backend cannot write a canvas (a Yjs document, ADR 0011), so the board carries the built-in template
/// <see cref="BuiltInTemplates.WelcomeId"/> and the first person who opens it with write access applies it and takes it off.
/// </summary>
public static class OnboardingEndpoints
{
    public const string EnglishSampleBoardName = "Welcome to Elysion";
    public const string GermanSampleBoardName = "Willkommen bei Elysion";

    public static IEndpointRouteBuilder MapOnboardingEndpoints(this IEndpointRouteBuilder routes)
    {
        var group = routes.MapGroup("/boards").WithTags("Boards");

        group.MapPost("/sample", CreateSampleBoard)
            .WithName("CreateSampleBoard")
            .Accepts<SampleBoardRequest>("application/json");
        group.MapDelete("/{id:guid}/starter-template", TakeStarterTemplate)
            .WithName("TakeStarterTemplate")
            .RequireAuthorization(BoardPolicies.Write);
        return routes;
    }

    /// <summary>
    /// <c>201</c> with the sample board the first time a person asks; <c>204</c> every later time, and when the setting is off, the
    /// person owns too many boards or is an integration. Only the first call counts: the person is marked onboarded in the same
    /// transaction as the board, so a sample board they delete is not made again.
    /// </summary>
    private static async Task<Results<Created<BoardDto>, NoContent>> CreateSampleBoard(
        SampleBoardRequest? request,
        HttpRequest http,
        IUserRepository users,
        IBoardRepository boards,
        IOptions<OnboardingOptions> onboarding,
        IOptions<QuotaOptions> quotas,
        IUnitOfWork unitOfWork,
        ICurrentUser user,
        IWebhookEvents webhooks,
        TimeProvider time,
        CancellationToken cancellationToken)
    {
        if (user.IsIntegration)
        {
            return TypedResults.NoContent();
        }

        var person = await users.FindForUpdateAsync(user.Id, cancellationToken);
        if (person is null || person.OnboardedAt is not null)
        {
            return TypedResults.NoContent();
        }

        var now = BoardEndpoints.TruncateToMicroseconds(time.GetUtcNow());
        person.OnboardedAt = now;
        if (!onboarding.Value.SampleBoardEnabled
            || await BoardEndpoints.OverBoardQuotaAsync(boards, quotas.Value, user, cancellationToken))
        {
            await unitOfWork.SaveChangesAsync(cancellationToken);
            return TypedResults.NoContent();
        }

        var board = BoardEndpoints.NewOwnedBoard(SampleBoardName(request?.Language), user, now);
        board.StarterTemplateId = BuiltInTemplates.WelcomeId;
        boards.Add(board);
        await webhooks.RaiseAsync(WebhookEventTypes.BoardCreated,
            board.Id,
            new { name = board.Name },
            cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        var location = UriHelper.BuildAbsolute(http.Scheme, http.Host, http.PathBase, $"/boards/{board.Id}");
        return TypedResults.Created(location, BoardDto.From(board));
    }

    /// <summary>
    /// <c>200</c> with the template the board's canvas is to start with, which is taken off the board, so the next one to open it
    /// does not apply it again; <c>204</c> when it has none (any more). Needs write access: a viewer cannot put it on the canvas.
    /// </summary>
    private static async Task<Results<Ok<StarterTemplateDto>, NoContent, NotFound>> TakeStarterTemplate(
        Guid id,
        IBoardRepository boards,
        IUnitOfWork unitOfWork,
        CancellationToken cancellationToken)
    {
        var board = await boards.FindForUpdateAsync(id, cancellationToken);
        if (board is null)
        {
            return TypedResults.NotFound();
        }

        if (board.StarterTemplateId is not { } templateId)
        {
            return TypedResults.NoContent();
        }

        board.StarterTemplateId = null;
        await unitOfWork.SaveChangesAsync(cancellationToken);
        return TypedResults.Ok(new StarterTemplateDto(templateId));
    }

    /// <summary>The sample board's name in the interface language; anything but German is English.</summary>
    internal static string SampleBoardName(string? language) =>
        string.Equals(language?.Trim(), "de", StringComparison.OrdinalIgnoreCase)
            ? GermanSampleBoardName
            : EnglishSampleBoardName;
}
