using System.Diagnostics.CodeAnalysis;

using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Entities;

namespace Elysion.BusinessBackend.Api.Invitations;

/// <summary>What a new link is made with, after the request passed the rules.</summary>
public sealed record NewInvitation(BoardRole Role, DateTimeOffset ExpiresAt, int? MaxUses);

/// <summary>What may be asked for when an invitation link is made (#734).</summary>
public static class InvitationRules
{
    /// <summary>Reads the request into a link, or into the errors of every field that is wrong.</summary>
    public static bool TryRead(CreateInvitationRequest? request,
        DateTimeOffset now,
        [NotNullWhen(true)] out NewInvitation? invitation,
        out Dictionary<string, string[]> errors)
    {
        errors = [];
        var role = BoardRole.Viewer;
        var roleName = request?.Role?.Trim();
        if (string.Equals(roleName, nameof(BoardRole.Editor), StringComparison.OrdinalIgnoreCase))
        {
            role = BoardRole.Editor;
        }
        else if (!string.Equals(roleName, nameof(BoardRole.Viewer), StringComparison.OrdinalIgnoreCase))
        {
            errors["role"] = ["The role of a link must be Editor or Viewer."];
        }

        if (request?.ExpiresInHours is not (>= Invitation.MinHours and <= Invitation.MaxHours))
        {
            errors["expiresInHours"] =
                [$"A link works for {Invitation.MinHours} to {Invitation.MaxHours} hours (30 days)."];
        }

        if (request?.MaxUses is not null and not (>= 1 and <= Invitation.MaxUsesLimit))
        {
            errors["maxUses"] = [$"The number of uses must be from 1 to {Invitation.MaxUsesLimit}, or left out."];
        }

        invitation = errors.Count > 0
            ? null
            : new NewInvitation(role, now.AddHours(request!.ExpiresInHours!.Value), request.MaxUses);
        return invitation is not null;
    }

    /// <summary>Why a board or room with this many active links gets no other one, or null when it may.</summary>
    public static string? RefuseAnother(int activeLinks) =>
        activeLinks >= Invitation.MaxActivePerTarget
            ? $"There are {Invitation.MaxActivePerTarget} active links already. Revoke one before making another."
            : null;
}
