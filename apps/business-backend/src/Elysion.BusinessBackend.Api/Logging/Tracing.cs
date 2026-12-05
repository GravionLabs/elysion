using System.Diagnostics;

using Npgsql;

using OpenTelemetry;
using OpenTelemetry.Exporter;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;

namespace Elysion.BusinessBackend.Api.Logging;

/// <summary>
/// Traces of the business backend (#891, docs/specs/business-backend.md "Logging"): a span for every request in (ASP.NET
/// Core), every call out (<see cref="HttpClient"/>) and every database command (Npgsql, under EF Core), the W3C trace
/// context of the caller taken over, the request id as the attribute <c>requestId</c>, exported over OTLP/HTTP like the
/// logs. Off unless <c>OTEL_EXPORTER_OTLP_TRACES_ENDPOINT</c> (or <c>OTEL_EXPORTER_OTLP_ENDPOINT</c>) is set: then nothing
/// is registered and nothing listens to the activities.
/// </summary>
public static class Tracing
{
    /// <summary>The span attribute with the request id: the name of the log field, so one filter finds both.</summary>
    public const string RequestIdAttribute = "requestId";

    /// <summary>
    /// What no span keeps (ADR 0025): the URL, its path and query (an invitation's secret is in a path), header values and
    /// the client's address. The route pattern (<c>http.route</c>) and the span name say what was called.
    /// </summary>
    public static readonly IReadOnlyList<string> RedactedAttributes =
    [
        "url.full", "url.path", "url.query", "url.original", "http.url", "http.target", "user_agent.original",
        "http.user_agent", "client.address", "http.client_ip",
    ];

    private static readonly string[] RedactedPrefixes = ["http.request.header.", "http.response.header."];

    private static readonly string[] QuietPaths = ["/health", "/metrics"];

    /// <summary>
    /// The OTLP/HTTP traces endpoint: <c>OTEL_EXPORTER_OTLP_TRACES_ENDPOINT</c> as it is, or
    /// <c>OTEL_EXPORTER_OTLP_ENDPOINT</c> with <c>/v1/traces</c>; null when neither is set. A setting that is no http(s)
    /// URL stops the start.
    /// </summary>
    internal static Uri? TracesEndpoint(IConfiguration configuration)
    {
        var own = configuration["OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"];
        var general = configuration["OTEL_EXPORTER_OTLP_ENDPOINT"];
        var (name, value) = !string.IsNullOrWhiteSpace(own)
            ? ("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", own.Trim())
            : !string.IsNullOrWhiteSpace(general)
                ? ("OTEL_EXPORTER_OTLP_ENDPOINT", general.Trim().TrimEnd('/') + "/v1/traces")
                : (null, null);
        if (value is null)
        {
            return null;
        }

        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https"))
        {
            throw new InvalidOperationException($"{name} must be an http(s) URL, got \"{value}\".");
        }

        return uri;
    }

    public static WebApplicationBuilder AddElysionTracing(this WebApplicationBuilder builder)
    {
        var endpoint = TracesEndpoint(builder.Configuration);
        if (endpoint is null)
        {
            return builder;
        }

        var headers = RequestLogging.ParseOtlpHeaders(
            builder.Configuration["OTEL_EXPORTER_OTLP_TRACES_HEADERS"]
            ?? builder.Configuration["OTEL_EXPORTER_OTLP_HEADERS"]);
        builder.Services.AddOpenTelemetry()
            .ConfigureResource(resource => resource.AddService(RequestLogging.ServiceName))
            .WithTracing(tracing => tracing
                .AddAspNetCoreInstrumentation(options =>
                    // Health checks and metrics run every few seconds: no span, as they get no info line.
                    options.Filter = context => !QuietPaths.Any(path =>
                        context.Request.Path.StartsWithSegments(path, StringComparison.Ordinal)))
                .AddHttpClientInstrumentation()
                .AddNpgsql()
                // Before the exporter's processor: what it removes is gone before a span is queued for export.
                .AddProcessor(new ElysionSpanProcessor())
                .AddOtlpExporter(options =>
                {
                    options.Endpoint = endpoint;
                    options.Protocol = OtlpExportProtocol.HttpProtobuf;
                    options.Headers = string.Join(',',
                        headers.Select(header =>
                            $"{header.Key}={Uri.EscapeDataString(header.Value)}"));
                }));
        return builder;
    }

    internal static bool IsRedacted(string key) =>
        RedactedAttributes.Contains(key) ||
        RedactedPrefixes.Any(prefix => key.StartsWith(prefix, StringComparison.Ordinal));
}

/// <summary>
/// Gives a span the request id of its parent (the request's own span gets it from <see cref="RequestIdMiddleware"/>) and
/// removes <see cref="Tracing.RedactedAttributes"/> when it ends.
/// </summary>
public sealed class ElysionSpanProcessor : BaseProcessor<Activity>
{
    public override void OnStart(Activity data)
    {
        if (data.GetTagItem(Tracing.RequestIdAttribute) is not null)
        {
            return;
        }

        for (var parent = data.Parent; parent is not null; parent = parent.Parent)
        {
            if (parent.GetTagItem(Tracing.RequestIdAttribute) is string requestId)
            {
                data.SetTag(Tracing.RequestIdAttribute, requestId);
                return;
            }
        }
    }

    public override void OnEnd(Activity data)
    {
        foreach (var key in data.TagObjects.Select(tag => tag.Key).Where(Tracing.IsRedacted).ToList())
        {
            // A null value removes the tag.
            data.SetTag(key, null);
        }
    }
}
