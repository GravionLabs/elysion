using Elysion.BusinessBackend.Api.Quotas;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

public class QuotaRulesTests
{
    [TestCase(0, true)]
    [TestCase(2, true)]
    [TestCase(3, false)]
    [TestCase(4, false)]
    public void Another_is_allowed_only_below_the_limit(int owned, bool allowed) =>
        QuotaRules.AllowsAnother(owned, 3).ShouldBe(allowed);
}
