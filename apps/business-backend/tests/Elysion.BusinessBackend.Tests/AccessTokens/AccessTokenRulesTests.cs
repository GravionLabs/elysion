using Elysion.BusinessBackend.Api.AccessTokens;
using Elysion.BusinessBackend.Api.Contracts;

using Shouldly;

namespace Elysion.BusinessBackend.Tests.AccessTokens;

/// <summary>Who manages personal access tokens and what may be asked for (#851).</summary>
[Category("UnitTest")]
public class AccessTokenRulesTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 5, 12, 0, 0, TimeSpan.Zero);

    private const string NameError = "A name is 1 to 100 characters.";

    private const string ScopesError =
        "Choose one or more of: boards:read, boards:write, members:write, snapshots:write, webhooks:write.";

    private const string DaysError = "A token expires after 1 to 365 days.";

    private static CreateAccessTokenRequest Request(string? name = "CI sync",
        string[]? scopes = null,
        int? days = 30) =>
        new(name, scopes ?? ["boards:read"], days);

    private static Dictionary<string, string[]> ErrorsOf(CreateAccessTokenRequest? request)
    {
        AccessTokenRules.TryRead(request, Now, out var token, out var errors).ShouldBeFalse();
        token.ShouldBeNull();
        return errors;
    }

    private static NewAccessToken Read(CreateAccessTokenRequest request)
    {
        AccessTokenRules.TryRead(request, Now, out var token, out var errors).ShouldBeTrue();
        errors.ShouldBeEmpty();
        return token.ShouldNotBeNull();
    }

    [Test]
    public void A_person_signed_in_to_elysion_manages_tokens() =>
        AccessTokenRules.RefuseCaller(null, isIntegration: false).ShouldBeNull();

    [TestCase(true, false)]
    [TestCase(false, true)]
    [TestCase(true, true)]
    public void A_token_or_an_integration_does_not(bool withToken, bool isIntegration) =>
        AccessTokenRules.RefuseCaller(withToken ? Guid.CreateVersion7() : null, isIntegration)
            .ShouldBe("Access tokens are managed by a person signed in to Elysion, not with a token.");

    [Test]
    public void The_name_is_trimmed() => Read(Request(name: "  CI sync ")).Name.ShouldBe("CI sync");

    [TestCase(1)]
    [TestCase(100)]
    public void A_name_of_1_to_100_characters_is_kept(int length) =>
        Read(Request(name: new string('n', length))).Name.Length.ShouldBe(length);

    [Test]
    public void The_limit_of_the_name_is_checked_after_trimming() =>
        Read(Request(name: $" {new string('n', 100)} ")).Name.Length.ShouldBe(100);

    [TestCase(null)]
    [TestCase("")]
    [TestCase("   ")]
    public void A_token_needs_a_name(string? name)
    {
        var errors = ErrorsOf(Request(name: name));

        errors.Keys.ShouldBe(["name"]);
        errors["name"].ShouldBe([NameError]);
    }

    [Test]
    public void A_name_over_a_hundred_characters_is_refused() =>
        ErrorsOf(Request(name: new string('n', 101)))["name"].ShouldBe([NameError]);

    [Test]
    public void The_known_scopes_asked_for_are_taken() =>
        Read(Request(scopes: ["boards:write", "boards:read"])).Scopes.ShouldBe(["boards:write", "boards:read"]);

    [TestCase("")]
    [TestCase("admin")]
    [TestCase("boards:read admin")]
    [TestCase("Boards:Read")]
    public void A_token_needs_at_least_one_known_scope_and_no_other(string asked)
    {
        var errors = ErrorsOf(Request(scopes: asked.Split(' ', StringSplitOptions.RemoveEmptyEntries)));

        errors.Keys.ShouldBe(["scopes"]);
        errors["scopes"].ShouldBe([ScopesError]);
    }

    [Test]
    public void An_empty_entry_is_no_scope() =>
        ErrorsOf(new("CI sync", ["boards:read", null!], 30))["scopes"].ShouldBe([ScopesError]);

    [TestCase(1)]
    [TestCase(365)]
    public void A_token_may_live_from_a_day_to_a_year(int days) =>
        Read(Request(days: days)).ExpiresAt.ShouldBe(Now.AddDays(days));

    [TestCase(null)]
    [TestCase(0)]
    [TestCase(-1)]
    [TestCase(366)]
    public void A_lifetime_outside_the_range_is_refused(int? days)
    {
        var errors = ErrorsOf(Request(days: days));

        errors.Keys.ShouldBe(["expiresInDays"]);
        errors["expiresInDays"].ShouldBe([DaysError]);
    }

    [Test]
    public void Every_wrong_field_is_named_at_once() =>
        ErrorsOf(Request(name: "", scopes: [], days: 0)).Keys.ShouldBe(["name", "scopes", "expiresInDays"]);

    [Test]
    public void A_missing_request_lacks_every_field() =>
        ErrorsOf(null).Keys.ShouldBe(["name", "scopes", "expiresInDays"]);

    [TestCase(0)]
    [TestCase(49)]
    public void Below_fifty_active_tokens_another_may_be_made(int active) =>
        AccessTokenRules.RefuseAnother(active).ShouldBeNull();

    [TestCase(50)]
    [TestCase(51)]
    public void With_fifty_active_tokens_no_other_is_made(int active) =>
        AccessTokenRules.RefuseAnother(active)
            .ShouldBe("You have 50 active tokens. Revoke one you no longer use first.");
}
