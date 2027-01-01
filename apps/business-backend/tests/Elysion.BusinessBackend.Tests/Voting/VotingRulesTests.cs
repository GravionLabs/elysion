using System.Text.Json;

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

    private const string ElementIdsError = "The element ids must be a list of up to 500 ids of 1 to 128 characters.";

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

    private static StartVotingRequest LimitedTo(string json) => new(null, 3, null, JsonElement.Parse(json));

    private static string Ids(int count) => JsonSerializer.Serialize(Enumerable.Range(1, count).Select(i => $"e{i}"));

    [Test]
    public void A_voting_without_element_ids_is_not_limited() => Read(new(null, 3, null)).ElementIds.ShouldBeNull();

    [TestCase("null")]
    [TestCase("[]")]
    public void Null_and_an_empty_list_do_not_limit_a_voting(string json) =>
        Read(LimitedTo(json)).ElementIds.ShouldBeNull();

    [Test]
    public void The_element_ids_are_trimmed_and_kept_once_in_the_order_sent() =>
        Read(LimitedTo("""["b", " a ", "b", "a", "B"]""")).ElementIds.ShouldBe(["b", "a", "B"]);

    [Test]
    public void Up_to_500_different_ids_of_up_to_128_characters_are_taken()
    {
        Read(LimitedTo(Ids(500).Replace("]", ",\"e1\"]", StringComparison.Ordinal))).ElementIds!.Count.ShouldBe(500);
        Read(LimitedTo($"[\"{new string('x', 128)}\"]")).ElementIds!.ShouldHaveSingleItem().Length.ShouldBe(128);
    }

    [TestCase("\"e1\"")]
    [TestCase("{}")]
    [TestCase("7")]
    [TestCase("[1]")]
    [TestCase("[\"e1\", null]")]
    [TestCase("[\"\"]")]
    [TestCase("[\"  \"]")]
    [TestCase("[\"\\ud800\"]")]
    public void Anything_but_a_list_of_ids_is_refused(string json)
    {
        var errors = ErrorsOf(LimitedTo(json));

        errors.Keys.ShouldBe(["elementIds"]);
        errors["elementIds"].ShouldBe([ElementIdsError]);
    }

    [Test]
    public void More_than_500_ids_or_an_id_over_128_characters_are_refused()
    {
        ErrorsOf(LimitedTo(Ids(501))).Keys.ShouldBe(["elementIds"]);
        ErrorsOf(LimitedTo($"[\"{new string('x', 129)}\"]")).Keys.ShouldBe(["elementIds"]);
    }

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
        VotingRules.RefuseVote(Session(1, VotingStatus.Closed), Voter, "e1").ShouldBe(closed);
    }

    [Test]
    public void A_closed_voting_is_named_before_the_votes_that_are_used_up() =>
        VotingRules.RefuseVote(Session(1, VotingStatus.Closed, Voter), Voter, "e1")!.Title.ShouldBe("Voting closed");

    [Test]
    public void A_person_below_their_votes_may_vote() =>
        VotingRules.RefuseVote(Session(2, VotingStatus.Open, Voter), Voter, "e1").ShouldBeNull();

    [TestCase(2)]
    [TestCase(3)]
    public void A_person_who_placed_all_votes_places_no_other(int placed) =>
        VotingRules.RefuseVote(Session(2, VotingStatus.Open, [.. Enumerable.Repeat(Voter, placed)]), Voter, "e1")
            .ShouldBe(new VotingRefusal("No votes left",
                "You have placed all 2 of your votes. Take one back to vote elsewhere."));

    [Test]
    public void The_votes_of_others_do_not_count()
    {
        var other = Guid.CreateVersion7();

        VotingRules.RefuseVote(Session(1, VotingStatus.Open, other, other), Voter, "e1").ShouldBeNull();
    }

    private static VotingSession Limited(VotingSession session)
    {
        session.ElementIds = ["e1", "e2"];
        return session;
    }

    [Test]
    public void A_limited_voting_takes_votes_for_its_elements_only()
    {
        VotingRules.RefuseVote(Limited(Session(1)), Voter, "e2").ShouldBeNull();
        VotingRules.RefuseVote(Limited(Session(1)), Voter, "e3")
            .ShouldBe(new VotingRefusal("Element not in this voting",
                "This voting is limited to other elements. Vote for one of those."));
    }

    [Test]
    public void A_closed_voting_and_no_votes_left_are_named_before_an_element_outside_the_list()
    {
        VotingRules.RefuseVote(Limited(Session(1, VotingStatus.Closed)), Voter, "e3")!.Title.ShouldBe("Voting closed");
        VotingRules.RefuseVote(Limited(Session(1, VotingStatus.Open, Voter)), Voter, "e3")!.Title
            .ShouldBe("No votes left");
    }

    [Test]
    public void The_refusal_of_a_second_open_voting_says_how_to_go_on() =>
        VotingRules.AlreadyOpen.ShouldBe(new VotingRefusal("Voting already open",
            "A voting is already open on this board. Close it before starting another."));
}
