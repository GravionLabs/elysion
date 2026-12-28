using Elysion.BusinessBackend.Api.Contracts;
using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Invitations;

using Shouldly;

namespace Elysion.BusinessBackend.Tests.Invitations;

/// <summary>What may be asked for when an invitation link is made (#734).</summary>
[Category("UnitTest")]
public class InvitationRulesTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 5, 12, 0, 0, TimeSpan.Zero);

    private const string RoleError = "The role of a link must be Editor or Viewer.";
    private const string HoursError = "A link works for 1 to 720 hours (30 days).";
    private const string UsesError = "The number of uses must be from 1 to 1000, or left out.";

    private static Dictionary<string, string[]> ErrorsOf(CreateInvitationRequest? request)
    {
        InvitationRules.TryRead(request, Now, out var invitation, out var errors).ShouldBeFalse();
        invitation.ShouldBeNull();
        return errors;
    }

    private static NewInvitation Read(CreateInvitationRequest request)
    {
        InvitationRules.TryRead(request, Now, out var invitation, out var errors).ShouldBeTrue();
        errors.ShouldBeEmpty();
        return invitation.ShouldNotBeNull();
    }

    [TestCase("Editor", BoardRole.Editor)]
    [TestCase("Viewer", BoardRole.Viewer)]
    [TestCase("  eDiToR ", BoardRole.Editor)]
    [TestCase("viewer", BoardRole.Viewer)]
    public void The_role_is_editor_or_viewer_in_any_case_and_trimmed(string role, BoardRole expected) =>
        Read(new(role, 24, null)).Role.ShouldBe(expected);

    [TestCase(null)]
    [TestCase("")]
    [TestCase("  ")]
    [TestCase("Owner")]
    [TestCase("Admin")]
    [TestCase("1")]
    public void Another_role_is_refused(string? role)
    {
        var errors = ErrorsOf(new(role, 24, null));

        errors.Keys.ShouldBe(["role"]);
        errors["role"].ShouldBe([RoleError]);
    }

    [TestCase(1)]
    [TestCase(720)]
    public void A_link_may_work_from_an_hour_to_thirty_days(int hours) =>
        Read(new("Viewer", hours, null)).ExpiresAt.ShouldBe(Now.AddHours(hours));

    [TestCase(null)]
    [TestCase(0)]
    [TestCase(-1)]
    [TestCase(721)]
    public void An_expiry_outside_the_range_is_refused(int? hours)
    {
        var errors = ErrorsOf(new("Viewer", hours, null));

        errors.Keys.ShouldBe(["expiresInHours"]);
        errors["expiresInHours"].ShouldBe([HoursError]);
    }

    [TestCase(null)]
    [TestCase(1)]
    [TestCase(1000)]
    public void The_uses_may_be_left_out_or_from_1_to_1000(int? maxUses) =>
        Read(new("Viewer", 24, maxUses)).MaxUses.ShouldBe(maxUses);

    [TestCase(0)]
    [TestCase(-1)]
    [TestCase(1001)]
    public void Uses_outside_the_range_are_refused(int maxUses)
    {
        var errors = ErrorsOf(new("Viewer", 24, maxUses));

        errors.Keys.ShouldBe(["maxUses"]);
        errors["maxUses"].ShouldBe([UsesError]);
    }

    [Test]
    public void Every_wrong_field_is_named_at_once() =>
        ErrorsOf(new("Owner", 0, 0)).Keys.ShouldBe(["role", "expiresInHours", "maxUses"]);

    [Test]
    public void A_missing_request_lacks_the_role_and_the_expiry() =>
        ErrorsOf(null).Keys.ShouldBe(["role", "expiresInHours"]);

    [TestCase(0)]
    [TestCase(49)]
    public void Below_fifty_active_links_another_may_be_made(int active) =>
        InvitationRules.RefuseAnother(active).ShouldBeNull();

    [TestCase(50)]
    [TestCase(51)]
    public void With_fifty_active_links_no_other_is_made(int active) =>
        InvitationRules.RefuseAnother(active)
            .ShouldBe("There are 50 active links already. Revoke one before making another.");
}
