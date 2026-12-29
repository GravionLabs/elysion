using System.Diagnostics.CodeAnalysis;

using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Entities;

namespace Elysion.BusinessBackend.Api.Voting;

/// <summary>What a new voting is made with, after the request passed the rules.</summary>
public sealed record NewVoting(string Name, int VotesPerPerson, bool Named);

/// <summary>Why something cannot be done with a voting as it stands.</summary>
public sealed record VotingRefusal(string Title, string Detail);

/// <summary>What may be asked for when a voting is started and when a vote is placed (#732, ADR 0029).</summary>
public static class VotingRules
{
    public static readonly VotingRefusal AlreadyOpen = new("Voting already open",
        "A voting is already open on this board. Close it before starting another.");

    private static readonly VotingRefusal Closed = new("Voting closed", "This voting is closed.");

    /// <summary>Reads the request into a voting, or into the errors of every field that is wrong.</summary>
    public static bool TryRead(StartVotingRequest? request,
        [NotNullWhen(true)] out NewVoting? voting,
        out Dictionary<string, string[]> errors)
    {
        errors = [];
        var name = (request?.Name ?? "").Trim();
        if (name.Length > VotingSession.MaxNameLength)
        {
            errors["name"] = [$"The name can have up to {VotingSession.MaxNameLength} characters."];
        }

        if (request?.VotesPerPerson is not (>= 1 and <= VotingSession.MaxVotesPerPerson))
        {
            errors["votesPerPerson"] =
                [$"The votes per person must be a whole number from 1 to {VotingSession.MaxVotesPerPerson}."];
        }

        voting = errors.Count > 0
            ? null
            : new NewVoting(name.Length == 0 ? VotingSession.DefaultName : name,
                request!.VotesPerPerson!.Value,
                request.Named == true);
        return voting is not null;
    }

    /// <summary>Reads the element a vote is for, or the error of the request.</summary>
    public static bool TryReadElement(CastVoteRequest? request,
        out string elementId,
        out Dictionary<string, string[]> errors)
    {
        errors = [];
        elementId = request?.ElementId?.Trim() ?? "";
        if (elementId.Length is 0 or > VotingSession.MaxElementIdLength)
        {
            errors["elementId"] =
                [$"The element id must be between 1 and {VotingSession.MaxElementIdLength} characters."];
        }

        return errors.Count == 0;
    }

    /// <summary>Why the votes of this voting cannot change, or null while it is open.</summary>
    public static VotingRefusal? RefuseChange(VotingSession session) =>
        session.Status == VotingStatus.Open ? null : Closed;

    /// <summary>Why this person cannot place another vote, or null when they can. A closed voting comes first.</summary>
    public static VotingRefusal? RefuseVote(VotingSession session, Guid userId) =>
        RefuseChange(session)
        ?? (session.Votes.Count(v => v.UserId == userId) >= session.VotesPerPerson
            ? new VotingRefusal("No votes left",
                $"You have placed all {session.VotesPerPerson} of your votes. Take one back to vote elsewhere.")
            : null);
}
