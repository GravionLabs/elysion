namespace Elysion.BusinessBackend.Api.Contracts;

/// <summary>The files a board's canvas uses (ADR 0039).</summary>
/// <param name="Version">The version of the stored document the list was read from.</param>
/// <param name="FileIds">The <c>fileId</c> of every image element that is not deleted.</param>
public sealed record FileReferencesRequest(long Version, IReadOnlyList<string?>? FileIds);
