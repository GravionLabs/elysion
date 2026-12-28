using System.Diagnostics.CodeAnalysis;

using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Entities;

namespace Elysion.BusinessBackend.Api.AccessTokens;

/// <summary>What a new token is made with, after the request passed the rules.</summary>
public sealed record NewAccessToken(string Name, IReadOnlyList<string> Scopes, DateTimeOffset ExpiresAt);

/// <summary>Who manages personal access tokens and what may be asked for (ADR 0033).</summary>
public static class AccessTokenRules
{
    /// <summary>Why this caller cannot manage tokens (only a person signed in to Elysion can), or null when they can.</summary>
    public static string? RefuseCaller(Guid? accessTokenId, bool isIntegration) =>
        accessTokenId is null && !isIntegration
            ? null
            : "Access tokens are managed by a person signed in to Elysion, not with a token.";

    /// <summary>Reads the request into a token, or into the errors of every field that is wrong.</summary>
    public static bool TryRead(CreateAccessTokenRequest? request,
        DateTimeOffset now,
        [NotNullWhen(true)] out NewAccessToken? token,
        out Dictionary<string, string[]> errors)
    {
        errors = [];
        var name = request?.Name?.Trim() ?? "";
        if (name.Length is 0 or > AccessToken.MaxNameLength)
        {
            errors["name"] = [$"A name is 1 to {AccessToken.MaxNameLength} characters."];
        }

        var scopes = request?.Scopes ?? [];
        if (scopes.Count == 0 || scopes.Any(s => s is null || !AccessTokenScopes.IsKnown(s)))
        {
            errors["scopes"] = [$"Choose one or more of: {string.Join(", ", AccessTokenScopes.All)}."];
        }

        if (request?.ExpiresInDays is not (>= 1 and <= AccessToken.MaxLifetimeDays))
        {
            errors["expiresInDays"] = [$"A token expires after 1 to {AccessToken.MaxLifetimeDays} days."];
        }

        token = errors.Count > 0
            ? null
            : new NewAccessToken(name, scopes, now.AddDays(request!.ExpiresInDays!.Value));
        return token is not null;
    }

    /// <summary>Why a person with this many active tokens gets no other one, or null when they may.</summary>
    public static string? RefuseAnother(int activeTokens) =>
        activeTokens >= AccessToken.MaxActivePerOwner
            ? $"You have {AccessToken.MaxActivePerOwner} active tokens. Revoke one you no longer use first."
            : null;
}
