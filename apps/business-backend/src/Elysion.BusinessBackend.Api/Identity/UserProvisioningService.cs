using System.Security.Claims;

using Ardalis.GuardClauses;

using Elysion.BusinessBackend.Api.Audit;
using Elysion.BusinessBackend.Api.Data;
using Elysion.BusinessBackend.Api.Data.Repositories;
using Elysion.BusinessBackend.Api.Entities;

using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

namespace Elysion.BusinessBackend.Api.Identity;

/// <summary>
/// Turns the authenticated principal into a local <see cref="User"/> (just-in-time: the first request of a
/// person creates the row) and keeps its email and display name in step with the token.
/// </summary>
/// <remarks>
/// Claim mapping, in one place (Keycloak's access token):
/// <list type="bullet">
/// <item><c>sub</c> → <see cref="User.Subject"/>. Required: a token without it is not a person we can name.</item>
/// <item><c>email</c> → <see cref="User.Email"/>. Optional.</item>
/// <item><see cref="User.DisplayName"/> by <see cref="DisplayNameOf"/>: <c>preferred_username</c> unless it looks like a
/// brokered account (an address or a GUID), else <c>name</c>, else <c>preferred_username</c>, <c>email</c>, <c>sub</c>:
/// a display name is never blank, whichever optional claims the realm leaves out. The shell uses the same order.</item>
/// </list>
/// </remarks>
public sealed class UserProvisioningService(
    IUserRepository users,
    IGroupRepository groups,
    IGroupSyncRepository groupSync,
    IAuditLog audit,
    IUnitOfWork unitOfWork,
    IMemoryCache cache,
    IOptions<OidcOptions> oidc,
    TimeProvider time)
{
    /// <summary>The most groups one token may put a person into; more are ignored (a token that long is a misconfiguration).</summary>
    public const int MaxGroupsPerToken = 500;

    /// <summary>How long a person's last claim is remembered; the sync reads the database again after it.</summary>
    private static readonly TimeSpan GroupClaimMemory = TimeSpan.FromHours(1);

    public const string SubjectClaim = "sub";
    public const string EmailClaim = "email";

    /// <summary>
    /// <c>false</c> when the identity provider does not vouch for the address: an account made by sign-up from an invitation link
    /// takes any address the person types (ADR 0035). Such an address is not kept (#972).
    /// </summary>
    public const string EmailVerifiedClaim = "email_verified";

    public const string PreferredUsernameClaim = "preferred_username";
    public const string NameClaim = "name";

    /// <summary>The client a Keycloak token was issued to; for a service account, the integration's client id.</summary>
    public const string AuthorizedPartyClaim = "azp";

    public const string ClientIdClaim = "client_id";

    /// <summary>The local user of the principal, or null when it has no <c>sub</c> claim.</summary>
    public async Task<User?> ProvisionAsync(ClaimsPrincipal principal, CancellationToken cancellationToken)
    {
        Guard.Against.Null(principal);
        var subject = Claim(principal, SubjectClaim);
        if (subject is null)
        {
            return null;
        }

        // A personal access token acts as its owner (ADR 0033): it carries no name or email to keep in step, and it never creates
        // anybody (the token's row points at an existing person).
        if (CallerCredential.IsAccessToken(principal))
        {
            return await users.FindBySubjectAsync(subject, cancellationToken);
        }

        // An integration (a Keycloak service account, ADR 0033) has no email; its name is its client id.
        var isIntegration = CallerCredential.IsIntegration(principal);
        // An address the provider marks as unverified is not the person's until they prove it: kept, it would be found by
        // "add a member by e-mail" and adopt the directory's pending groups of whoever owns it (#972). No claim at all (a provider
        // that does not send it) keeps today's trust in the address.
        var email = isIntegration || IsUnverified(principal) ? null : Claim(principal, EmailClaim);
        var displayName = isIntegration
            ? Claim(principal, AuthorizedPartyClaim) ?? Claim(principal, ClientIdClaim) ?? subject
            : DisplayNameOf(Claim(principal, PreferredUsernameClaim),
                Claim(principal, NameClaim),
                email,
                subject);
        displayName = Truncate(displayName, User.MaxDisplayNameLength);
        email = email is null ? null : Truncate(email, User.MaxEmailLength);

        var user = await users.FindBySubjectForUpdateAsync(subject, cancellationToken);
        if (user is null)
        {
            // A token can carry a longer subject than the model keeps; refuse it rather than store a cut one.
            if (subject.Length > User.MaxSubjectLength)
            {
                return null;
            }

            var created = User.Create(Guid.CreateVersion7(), subject, displayName, email, time.GetUtcNow());
            created.LastSeenAt = created.CreatedAt;
            created.IsIntegration = isIntegration;
            // Another request may have created the same person since the lookup: the repository returns its row.
            user = await users.GetOrAddAsync(created, cancellationToken);
            if (!ReferenceEquals(user, created))
            {
                await UpdateAsync(user, email, displayName, cancellationToken);
            }
            else if (email is not null)
            {
                // The directory may have listed the person in linked groups before they ever came (the Graph sync, #667).
                await groupSync.AdoptPendingAsync(user.Id, email, time.GetUtcNow(), cancellationToken);
            }
        }
        else
        {
            await UpdateAsync(user, email, displayName, cancellationToken);
        }

        // An integration is in no group of the identity provider.
        if (!user.IsDeactivated && !user.IsIntegration)
        {
            await SyncGroupsAsync(user, principal, cancellationToken);
        }

        return user;
    }

    /// <summary>
    /// The name shown for a person: the username, unless it looks like a brokered account (it contains <c>@</c> or is a
    /// GUID, which is what Entra ID makes of it), then the name; else the name, the username, the email, the subject.
    /// The same order as <c>displayNameOf</c> in the shell, written down in docs/specs/identity.md.
    /// </summary>
    public static string DisplayNameOf(string? preferredUsername, string? name, string? email, string subject)
    {
        var brokered = preferredUsername is not null
                       && (preferredUsername.Contains('@') || Guid.TryParse(preferredUsername, out _));
        return (brokered ? null : preferredUsername) ?? name ?? preferredUsername ?? email ?? subject;
    }

    private async Task UpdateAsync(User user, string? email, string displayName, CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        var seen = user.LastSeenAt is null || now - user.LastSeenAt.Value >= User.SeenInterval;
        if (user.Email != email || user.DisplayName != displayName || seen)
        {
            user.Email = email;
            user.DisplayName = displayName;
            if (seen)
            {
                user.LastSeenAt = now;
            }

            await unitOfWork.SaveChangesAsync(cancellationToken);
        }
    }

    /// <summary>
    /// Makes the person's memberships in linked groups the claim's values (ADR 0027): groups that do not exist yet are created, the
    /// ones left out of the claim are dropped, local groups are not touched. A claim that is the one seen last (a hash of the sorted
    /// values, remembered per person for an hour) costs no database call; memberships are therefore as fresh as the token, and a
    /// change made in the database by hand is noticed after the hour at the latest.
    /// </summary>
    private async Task SyncGroupsAsync(User user, ClaimsPrincipal principal, CancellationToken cancellationToken)
    {
        var claimName = oidc.Value.GroupsClaim;
        if (string.IsNullOrWhiteSpace(claimName))
        {
            return;
        }

        // A value that is not a usable id (empty, over 255 characters) is left out rather than cut: a cut id would be another group's.
        var values = principal.FindAll(claimName)
            .Select(c => c.Value.Trim())
            .Where(v => v.Length is >= 1 and <= Group.MaxExternalIdLength)
            .Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal)
            .Take(MaxGroupsPerToken)
            .ToList();
        var hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
            System.Text.Encoding.UTF8.GetBytes(string.Join('\n', values))));
        var key = (typeof(UserProvisioningService), user.Id);
        if (cache.TryGetValue(key, out string? seen) && seen == hash)
        {
            return;
        }

        // One entry per changed set ("groups from the identity provider: +2 -1"), written in the same commit; the person is the actor
        // (the request has no current user yet while it is being provisioned).
        await groups.SetLinkedMembershipsAsync(user.Id,
            values,
            time.GetUtcNow(),
            (added, removed) => audit.Record(AuditActions.GroupsSynced,
                AuditActions.User,
                user.Id,
                new { added, removed },
                user.Id),
            cancellationToken);
        cache.Set(key, hash, GroupClaimMemory);
    }

    private static bool IsUnverified(ClaimsPrincipal principal) =>
        string.Equals(principal.FindFirst(EmailVerifiedClaim)?.Value, "false", StringComparison.OrdinalIgnoreCase);

    private static string? Claim(ClaimsPrincipal principal, string type)
    {
        var value = principal.FindFirst(type)?.Value;
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }

    private static string Truncate(string value, int max) => value.Length <= max ? value : value[..max];
}
