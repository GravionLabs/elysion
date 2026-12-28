using Elysion.BusinessBackend.Api.Entities;

namespace Elysion.BusinessBackend.Api.Webhooks;

/// <summary>
/// What follows an attempt. <paramref name="Status"/> is the delivery's; while it is pending, <paramref name="NextAttemptAt"/>
/// says when it is tried again. A <paramref name="DisabledReason"/> switches the endpoint off.
/// </summary>
public sealed record WebhookAttemptOutcome(
    WebhookDeliveryStatus Status,
    string? Error,
    DateTimeOffset? FailingSince,
    DateTimeOffset? NextAttemptAt,
    string? DisabledReason);

/// <summary>What follows an attempt to deliver a webhook (ADR 0033, #853): done, try again, give up, or switch the endpoint off.</summary>
public static class WebhookAttemptRules
{
    /// <summary>How long a delivery is retried.</summary>
    public static readonly TimeSpan RetryWindow = TimeSpan.FromHours(24);

    /// <summary>How long an endpoint may fail before it is switched off.</summary>
    public static readonly TimeSpan DisableAfter = TimeSpan.FromHours(24);

    private static readonly TimeSpan FirstRetry = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan LongestRetry = TimeSpan.FromHours(1);

    /// <summary>The wait after the <paramref name="attempts"/>th failed attempt: 30 s, doubling, at most an hour.</summary>
    public static TimeSpan Backoff(int attempts)
    {
        var exponent = Math.Clamp(attempts - 1, 0, 20);
        var wait = FirstRetry * Math.Pow(2, exponent);
        return wait < LongestRetry ? wait : LongestRetry;
    }

    /// <param name="attempt">How the attempt went.</param>
    /// <param name="attempts">The attempts made for this delivery, this one included.</param>
    /// <param name="createdAt">When the delivery was staged.</param>
    /// <param name="failingSince">The endpoint's first failed attempt since its last success, before this attempt.</param>
    /// <param name="now">When the attempt is recorded.</param>
    public static WebhookAttemptOutcome After(WebhookAttempt attempt,
        int attempts,
        DateTimeOffset createdAt,
        DateTimeOffset? failingSince,
        DateTimeOffset now)
    {
        var error = attempt.Error is { Length: > WebhookDelivery.MaxErrorLength }
            ? attempt.Error[..WebhookDelivery.MaxErrorLength]
            : attempt.Error;
        if (attempt.Succeeded)
        {
            return new(WebhookDeliveryStatus.Succeeded, error, null, null, null);
        }

        var since = failingSince ?? now;
        if (now - since >= DisableAfter)
        {
            var reason =
                $"Switched off on {now:yyyy-MM-dd HH:mm} UTC: no delivery succeeded for 24 hours. The last attempt: {attempt.Error}";
            return new(WebhookDeliveryStatus.Failed,
                error,
                since,
                null,
                reason.Length > WebhookEndpoint.MaxReasonLength ? reason[..WebhookEndpoint.MaxReasonLength] : reason);
        }

        return now - createdAt >= RetryWindow
            ? new(WebhookDeliveryStatus.Failed, error, since, null, null)
            : new(WebhookDeliveryStatus.Pending, error, since, now + Backoff(attempts), null);
    }
}
