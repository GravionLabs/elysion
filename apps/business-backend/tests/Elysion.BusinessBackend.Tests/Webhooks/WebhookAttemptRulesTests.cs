using Elysion.BusinessBackend.Api.Entities;
using Elysion.BusinessBackend.Api.Webhooks;

using Shouldly;

namespace Elysion.BusinessBackend.Tests.Webhooks;

/// <summary>What follows an attempt to deliver a webhook (ADR 0033, #853).</summary>
[Category("UnitTest")]
public class WebhookAttemptRulesTests
{
    private static readonly DateTimeOffset Now = new(2026, 10, 5, 12, 0, 0, TimeSpan.Zero);

    private static readonly WebhookAttempt Failure = new(false, 500, 40, "HTTP 500.");

    private static readonly TimeSpan Day = TimeSpan.FromHours(24);

    private static readonly TimeSpan Second = TimeSpan.FromSeconds(1);

    [TestCase(1, 30)]
    [TestCase(2, 60)]
    [TestCase(3, 120)]
    [TestCase(7, 1920)]
    [TestCase(8, 3600)] // at most an hour
    [TestCase(30, 3600)]
    public void The_wait_doubles_from_thirty_seconds_up_to_an_hour(int attempts, int seconds) =>
        WebhookAttemptRules.Backoff(attempts).ShouldBe(TimeSpan.FromSeconds(seconds));

    [Test]
    public void A_success_ends_the_failing_period_however_long_it_was() =>
        WebhookAttemptRules.After(new(true, 204, 5, null), 9, Now - Day - Day, Now - Day - Day, Now)
            .ShouldBe(new WebhookAttemptOutcome(WebhookDeliveryStatus.Succeeded, null, null, null, null));

    [Test]
    public void The_first_failure_starts_the_failing_period_and_is_tried_again_after_the_wait() =>
        WebhookAttemptRules.After(Failure, 1, Now, null, Now)
            .ShouldBe(new WebhookAttemptOutcome(WebhookDeliveryStatus.Pending,
                "HTTP 500.",
                Now,
                Now.AddSeconds(30),
                null));

    [Test]
    public void A_later_failure_keeps_the_start_of_the_failing_period_and_waits_longer()
    {
        var outcome = WebhookAttemptRules.After(Failure, 3, Now.AddHours(-1), Now.AddHours(-1), Now);

        outcome.FailingSince.ShouldBe(Now.AddHours(-1));
        outcome.NextAttemptAt.ShouldBe(Now.AddSeconds(120));
    }

    [Test]
    public void A_delivery_younger_than_a_day_is_tried_again() =>
        WebhookAttemptRules.After(Failure, 9, Now - Day + Second, null, Now)
            .Status.ShouldBe(WebhookDeliveryStatus.Pending);

    [Test]
    public void A_delivery_a_day_old_is_given_up_and_the_endpoint_stays_on() =>
        WebhookAttemptRules.After(Failure, 9, Now - Day, Now.AddHours(-1), Now)
            .ShouldBe(new WebhookAttemptOutcome(WebhookDeliveryStatus.Failed,
                "HTTP 500.",
                Now.AddHours(-1),
                null,
                null));

    [Test]
    public void An_endpoint_failing_for_less_than_a_day_stays_on() =>
        WebhookAttemptRules.After(Failure, 1, Now, Now - Day + Second, Now).DisabledReason.ShouldBeNull();

    [Test]
    public void A_day_of_failures_switches_the_endpoint_off_with_the_reason() =>
        WebhookAttemptRules.After(Failure, 1, Now, Now - Day, Now)
            .ShouldBe(new WebhookAttemptOutcome(WebhookDeliveryStatus.Failed,
                "HTTP 500.",
                Now - Day,
                null,
                "Switched off on 2026-10-05 12:00 UTC: no delivery succeeded for 24 hours. The last attempt: HTTP 500."));

    [TestCase(300, 300)]
    [TestCase(301, 300)]
    public void A_long_error_is_cut(int length, int kept) =>
        WebhookAttemptRules.After(Failure with { Error = new('x', length) }, 1, Now, null, Now)
            .Error.ShouldBe(new string('x', kept));

    [Test]
    public void A_long_reason_is_cut()
    {
        var outcome = WebhookAttemptRules.After(Failure with { Error = new('x', 600) }, 1, Now, Now - Day, Now);

        var reason = outcome.DisabledReason.ShouldNotBeNull();
        reason.Length.ShouldBe(500);
        reason.ShouldStartWith("Switched off on 2026-10-05 12:00 UTC:");
        reason.ShouldEndWith("xxx");
    }
}
