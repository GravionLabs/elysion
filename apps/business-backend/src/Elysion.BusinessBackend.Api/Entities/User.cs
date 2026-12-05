using Ardalis.GuardClauses;

namespace Elysion.BusinessBackend.Api.Entities;

/// <summary>
/// A person known to Elysion. The row is created the first time a Keycloak token for the person is seen
/// (just-in-time, #115); the identity provider stays the source of truth for who they are.
/// </summary>
public class User
{
    public const int MaxSubjectLength = 255;
    public const int MaxEmailLength = 320;
    public const int MaxDisplayNameLength = 200;

    /// <summary>The local key, which other tables point at.</summary>
    public Guid Id { get; set; }

    /// <summary>
    /// The token's <c>sub</c> claim: the join to the identity provider. Unique. Not the email, which a
    /// person can change and an identity provider can reuse.
    /// </summary>
    public required string Subject { get; set; }

    /// <summary>The email as of the last sign-in; absent when the provider has none for the person.</summary>
    public string? Email { get; set; }

    public required string DisplayName { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>
    /// When the person last made an authenticated request, rounded to the throttle of <see cref="SeenInterval"/> (a board session
    /// would otherwise write on every request). Null for a person who has not been seen since this was introduced.
    /// </summary>
    public DateTimeOffset? LastSeenAt { get; set; }

    /// <summary>
    /// When an administrator deactivated the person (#668), or null for a person who may use Elysion. A deactivated person is refused
    /// on every request, is not found by the people search and stays in member lists as deactivated. The identity provider is not told.
    /// </summary>
    public DateTimeOffset? DeactivatedAt { get; set; }

    public bool IsDeactivated => DeactivatedAt is not null;

    /// <summary>
    /// Whether this is an integration (ADR 0033, #851): a Keycloak service account with the realm role <c>elysion-integration</c>,
    /// not a person. It has no email, its name is the client id, it is accepted on the public API only (the BFF refuses it
    /// elsewhere), and otherwise it is a user like any other: it sees what it was added to.
    /// </summary>
    public bool IsIntegration { get; set; }

    /// <summary>
    /// When the person's first run was dealt with (#960): their sample board was made, or it was not because the setting
    /// <c>SAMPLE_BOARD_ENABLED</c> was off or they owned too many boards. Null until then; set once and never cleared, so a
    /// deleted sample board is not made again. People who existed before this was introduced count as done (migration
    /// <c>AddOnboarding</c>).
    /// </summary>
    public DateTimeOffset? OnboardedAt { get; set; }

    /// <summary>The least time between two writes of <see cref="LastSeenAt"/>.</summary>
    public static readonly TimeSpan SeenInterval = TimeSpan.FromMinutes(5);

    public List<BoardMembership> Memberships { get; set; } = [];

    /// <summary>A user with a subject, a display name and (optionally) an email that fit the model.</summary>
    public static User Create(Guid id, string subject, string displayName, string? email, DateTimeOffset createdAt)
    {
        Guard.Against.Default(id);
        Guard.Against.NullOrWhiteSpace(subject);
        Guard.Against.InvalidInput(subject, nameof(subject), s => s.Length <= MaxSubjectLength);
        Guard.Against.NullOrWhiteSpace(displayName);
        Guard.Against.InvalidInput(displayName, nameof(displayName), n => n.Trim().Length <= MaxDisplayNameLength);
        if (email is not null)
        {
            Guard.Against.InvalidInput(email, nameof(email), e => e.Length <= MaxEmailLength);
        }

        return new User
        {
            Id = id,
            Subject = subject,
            DisplayName = displayName.Trim(),
            Email = string.IsNullOrWhiteSpace(email) ? null : email.Trim(),
            CreatedAt = createdAt,
        };
    }
}
