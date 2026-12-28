using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Voting;

using Shouldly;

namespace Elysion.BusinessBackend.Tests.Voting;

/// <summary>What may be asked for when a voting is started and when a vote is placed (#732, ADR 0029).</summary>
[Category("UnitTest")]
public class VotingRulesTests
{
    private const string NameError = "The name can have up to 80 characters.";
    private const string VotesError = "The votes per person must be a whole number from 1 to 100.";
    private const string ElementError = "The element id must be between 1 and 128 characters.";

    private static readonly Guid Voter = Guid.CreateVersion7();

    private static Dictionary<string, string[]> ErrorsOf(StartVotingRequest? request)
    {
        VotingRules.TryRead(request, out var voting, out var errors).ShouldBeFalse();
        voting.ShouldBeNull();
        return errors;
    }

    private static NewVoting Read(StartVotingRequest request)
    {
        VotingRules.TryRead(request, out var voting, out var errors).ShouldBeTrue();
        errors.ShouldBeEmpty();
        return voting.ShouldNotBeNull();
    }

    private static VotingSession Session(int votesPerPerson,
        VotingStatus status = VotingStatus.Open,
        params Guid[] voters) =>
        new()
        {
            Name = "Voting",
            StartedBySubject = "kc-owner",
            StartedByName = "Owner",
            VotesPerPerson = votesPerPerson,
            Status = status,
            Votes = voters.Select(v => new Vote { UserId = v, ElementId = "e1" }).ToList(),
        };

    [Test]
    public void The_name_is_trimmed() => Read(new("  Top picks ", 3, null)).Name.ShouldBe("Top picks");

    [TestCase(null)]
    [TestCase("")]
    [TestCase("   ")]
    public void A_voting_without_a_name_is_called_Voting(string? name) =>
        Read(new(name, 3, null)).Name.ShouldBe("Voting");

    [TestCase(null, false)]
    [TestCase(false, false)]
    [TestCase(true, true)]
    public void A_voting_names_the_voters_only_when_asked(bool? named, bool expected) =>
        Read(new("x", 3, named)).Named.ShouldBe(expected);

    [Test]
    public void A_name_of_80_characters_is_kept_also_between_blanks() =>
        Read(new($" {new string('x', 80)} ", 3, null)).Name.Length.ShouldBe(80);

    [Test]
    public void A_name_over_80_characters_is_refused()
    {
        var errors = ErrorsOf(new(new string('x', 81), 3, null));

        errors.Keys.ShouldBe(["name"]);
        errors["name"].ShouldBe([NameError]);
    }

    [TestCase(1)]
    [TestCase(100)]
    public void A_person_may_have_1_to_100_votes(int votes) =>
        Read(new(null, votes, null)).VotesPerPerson.ShouldBe(votes);

    [TestCase(null)]
    [TestCase(0)]
    [TestCase(-1)]
    [TestCase(101)]
    public void Votes_per_person_outside_the_range_are_refused(int? votes)
    {
        var errors = ErrorsOf(new(null, votes, null));

        errors.Keys.ShouldBe(["votesPerPerson"]);
        errors["votesPerPerson"].ShouldBe([VotesError]);
    }

    [Test]
    public void Every_wrong_field_is_named_at_once() =>
        ErrorsOf(new(new string('x', 81), 0, null)).Keys.ShouldBe(["name", "votesPerPerson"]);

    [Test]
    public void A_missing_request_lacks_the_votes_per_person() => ErrorsOf(null).Keys.ShouldBe(["votesPerPerson"]);

    [Test]
    public void The_element_of_a_vote_is_trimmed()
    {
        VotingRules.TryReadElement(new("  e1 "), out var elementId, out var errors).ShouldBeTrue();

        elementId.ShouldBe("e1");
        errors.ShouldBeEmpty();
    }

    [TestCase(1)]
    [TestCase(128)]
    public void An_element_id_of_1_to_128_characters_is_taken(int length) =>
        VotingRules.TryReadElement(new(new string('x', length)), out _, out _).ShouldBeTrue();

    [TestCase(null)]
    [TestCase("")]
    [TestCase("   ")]
    public void A_vote_needs_an_element(string? elementId)
    {
        VotingRules.TryReadElement(new(elementId), out _, out var errors).ShouldBeFalse();

        errors.Keys.ShouldBe(["elementId"]);
        errors["elementId"].ShouldBe([ElementError]);
    }

    [Test]
    public void An_element_id_over_128_characters_or_a_missing_request_is_refused()
    {
        VotingRules.TryReadElement(new(new string('x', 129)), out _, out var tooLong).ShouldBeFalse();
        VotingRules.TryReadElement(null, out _, out var missing).ShouldBeFalse();

        tooLong["elementId"].ShouldBe([ElementError]);
        missing["elementId"].ShouldBe([ElementError]);
    }

    [Test]
    public void An_open_voting_can_change() => VotingRules.RefuseChange(Session(1)).ShouldBeNull();

    [Test]
    public void A_closed_voting_cannot_change_and_takes_no_vote()
    {
        var closed = new VotingRefusal("Voting closed", "This voting is closed.");

        VotingRules.RefuseChange(Session(1, VotingStatus.Closed)).ShouldBe(closed);
        VotingRules.RefuseVote(Session(1, VotingStatus.Closed), Voter).ShouldBe(closed);
    }

    [Test]
    public void A_closed_voting_is_named_before_the_votes_that_are_used_up() =>
        VotingRules.RefuseVote(Session(1, VotingStatus.Closed, Voter), Voter)!.Title.ShouldBe("Voting closed");

    [Test]
    public void A_person_below_their_votes_may_vote() =>
        VotingRules.RefuseVote(Session(2, VotingStatus.Open, Voter), Voter).ShouldBeNull();

    [TestCase(2)]
    [TestCase(3)]
    public void A_person_who_placed_all_votes_places_no_other(int placed) =>
        VotingRules.RefuseVote(Session(2, VotingStatus.Open, [.. Enumerable.Repeat(Voter, placed)]), Voter)
            .ShouldBe(new VotingRefusal("No votes left",
                "You have placed all 2 of your votes. Take one back to vote elsewhere."));

    [Test]
    public void The_votes_of_others_do_not_count()
    {
        var other = Guid.CreateVersion7();

        VotingRules.RefuseVote(Session(1, VotingStatus.Open, other, other), Voter).ShouldBeNull();
    }

    [Test]
    public void The_refusal_of_a_second_open_voting_says_how_to_go_on() =>
        VotingRules.AlreadyOpen.ShouldBe(new VotingRefusal("Voting already open",
            "A voting is already open on this board. Close it before starting another."));
}
