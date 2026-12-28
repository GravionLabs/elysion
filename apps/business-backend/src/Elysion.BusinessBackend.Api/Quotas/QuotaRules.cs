namespace Elysion.BusinessBackend.Api.Quotas;

/// <summary>Whether a quota of <see cref="QuotaOptions"/> leaves room for one more.</summary>
public static class QuotaRules
{
    /// <summary>
    /// False at the limit and above it: a person who owns more than the limit (it was lowered, or an administrator
    /// handed them rooms) keeps them all and only cannot make another.
    /// </summary>
    public static bool AllowsAnother(int owned, int limit) => owned < limit;
}
