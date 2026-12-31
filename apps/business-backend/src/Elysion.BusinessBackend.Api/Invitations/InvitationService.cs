using Elysion.BusinessBackend.Api.Audit;
using Elysion.BusinessBackend.Api.Authorization;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Webhooks;

using Microsoft.EntityFrameworkCore;

namespace Elysion.BusinessBackend.Api.Invitations;

public enum AcceptOutcome
{
    Joined,
    AlreadyEnough,
    Unknown,
    Gone,
}

/// <summary>What reserving a sign-up of a link gave (#957).</summary>
public enum SignUpOutcome
{
    Reserved,
    Unknown,
    Gone,
}

public sealed record AcceptResult(
    AcceptOutcome Outcome,
    string Kind = "",
    Guid TargetId = default,
    BoardRole Role = default);

/// <summary>
/// Following an invitation link (#734). A use is counted only when the link added a membership or raised one: someone who
/// has the link's role or a higher one already (also through a room, or as the creator) is told their role and nothing
/// changes, so a link is not used up by people who did not need it. The person's own membership row is the one that is
/// added or raised; the creator and the room's role are not touched.
/// </summary>
public sealed class InvitationService(
    IInvitationRepository invitations,
    IBoardRepository boards,
    IRoomRepository rooms,
    IMembershipRepository boardMemberships,
    IRoomMembershipRepository roomMemberships,
    IAuditLog audit,
    IWebhookEvents webhooks,
    IUnitOfWork unitOfWork,
    TimeProvider time)
{
    private const int Attempts = 3;

    public async Task<AcceptResult> AcceptAsync(string token, Guid userId, CancellationToken cancellationToken)
    {
        if (!InvitationTokens.LooksValid(token))
        {
            return new(AcceptOutcome.Unknown);
        }

        var hash = InvitationTokens.Hash(token);
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                return await TryAcceptAsync(hash, userId, cancellationToken);
            }
            catch (DbUpdateConcurrencyException) when (attempt < Attempts)
            {
                // Somebody else used the link at the same moment: look at it again (it may be used up now).
                unitOfWork.DiscardChanges();
            }
        }
    }

    /// <summary>
    /// Reserves one account of the link before the BFF creates it at Keycloak (#957, ADR 0035): the link must work and have made fewer
    /// accounts than its number of uses. Nothing else changes: the person joins when they follow the link after signing in.
    /// </summary>
    public async Task<SignUpOutcome> ReserveSignUpAsync(string token, CancellationToken cancellationToken)
    {
        if (!InvitationTokens.LooksValid(token))
        {
            return SignUpOutcome.Unknown;
        }

        var hash = InvitationTokens.Hash(token);
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                var invitation = await invitations.FindByHashForUpdateAsync(hash, cancellationToken);
                if (invitation is null)
                {
                    return SignUpOutcome.Unknown;
                }

                if (!invitation.AllowsSignUp(time.GetUtcNow()))
                {
                    return SignUpOutcome.Gone;
                }

                invitation.SignUps++;
                await unitOfWork.SaveChangesAsync(cancellationToken);
                return SignUpOutcome.Reserved;
            }
            catch (DbUpdateConcurrencyException) when (attempt < Attempts)
            {
                // Somebody else signed up or used the link at the same moment: look at it again.
                unitOfWork.DiscardChanges();
            }
        }
    }

    /// <summary>Gives a reservation back: Keycloak did not create the account (#957). An unknown token or none reserved is a no-op.</summary>
    public async Task ReleaseSignUpAsync(string token, CancellationToken cancellationToken)
    {
        if (!InvitationTokens.LooksValid(token))
        {
            return;
        }

        var hash = InvitationTokens.Hash(token);
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                var invitation = await invitations.FindByHashForUpdateAsync(hash, cancellationToken);
                if (invitation is null || invitation.SignUps == 0)
                {
                    return;
                }

                invitation.SignUps--;
                await unitOfWork.SaveChangesAsync(cancellationToken);
                return;
            }
            catch (DbUpdateConcurrencyException) when (attempt < Attempts)
            {
                unitOfWork.DiscardChanges();
            }
        }
    }

    private async Task<AcceptResult> TryAcceptAsync(string hash, Guid userId, CancellationToken cancellationToken)
    {
        var invitation = await invitations.FindByHashForUpdateAsync(hash, cancellationToken);
        if (invitation is null)
        {
            return new(AcceptOutcome.Unknown);
        }

        if (!invitation.IsActive(time.GetUtcNow()))
        {
            return new(AcceptOutcome.Gone);
        }

        var isBoard = invitation.BoardId is not null;
        var targetId = (invitation.BoardId ?? invitation.RoomId)!.Value;
        var current = isBoard
            ? await boards.GetRoleAsync(targetId, userId, cancellationToken)
            : await rooms.GetRoleAsync(targetId, userId, cancellationToken);
        var kind = isBoard ? "board" : "room";
        if (current is { } have && BoardPolicies.Rank(have) >= BoardPolicies.Rank(invitation.Role))
        {
            return new(AcceptOutcome.AlreadyEnough, kind, targetId, have);
        }

        var now = time.GetUtcNow();
        if (isBoard)
        {
            var own = await boardMemberships.FindForUpdateAsync(targetId, userId, cancellationToken);
            if (own is null)
            {
                boardMemberships.Add(BoardMembership.Create(targetId, userId, invitation.Role, now));
                await webhooks.RaiseAsync(WebhookEventTypes.MemberAdded,
                    targetId,
                    new { userId, role = invitation.Role.ToString() },
                    cancellationToken,
                    userId);
            }
            else
            {
                var previous = own.Role;
                own.Role = invitation.Role;
                if (previous != invitation.Role)
                {
                    await webhooks.RaiseAsync(WebhookEventTypes.MemberRoleChanged,
                        targetId,
                        new { userId, previousRole = previous.ToString(), role = invitation.Role.ToString() },
                        cancellationToken,
                        userId);
                }
            }
        }
        else
        {
            var own = await roomMemberships.FindForUpdateAsync(targetId, userId, cancellationToken);
            if (own is null)
            {
                roomMemberships.Add(RoomMembership.Create(targetId, userId, invitation.Role, now));
            }
            else
            {
                own.Role = invitation.Role;
            }
        }

        invitation.Uses++;
        audit.Record(AuditActions.InvitationAccepted,
            isBoard ? AuditActions.Board : AuditActions.Room,
            targetId,
            new { invitationId = invitation.Id, userId, role = invitation.Role.ToString() },
            userId);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        return new(AcceptOutcome.Joined, kind, targetId, invitation.Role);
    }
}
