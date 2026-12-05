using System.Diagnostics;

using Elysion.BusinessBackend.Api.Logging;

using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

using OpenTelemetry.Trace;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>
/// The traces of the business backend (#891): off without an endpoint, the request id on every span of a request, and
/// no URL, query, header value or client address in a span (ADR 0025).
/// </summary>
public class TracingTests
{
    private static IConfiguration Configuration(params (string Key, string Value)[] values) =>
        new ConfigurationBuilder()
            .AddInMemoryCollection(values.Select(value => new KeyValuePair<string, string?>(value.Key, value.Value)))
            .Build();

    [Test]
    public void The_endpoint_is_the_traces_one_or_the_general_one_with_its_path_and_nothing_without_either()
    {
        Tracing.TracesEndpoint(Configuration()).ShouldBeNull();
        Tracing.TracesEndpoint(Configuration(("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", " "))).ShouldBeNull();
        Tracing.TracesEndpoint(Configuration(("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", "http://viewer:18890/v1/traces")))
            .ShouldBe(new Uri("http://viewer:18890/v1/traces"));
        Tracing.TracesEndpoint(Configuration(("OTEL_EXPORTER_OTLP_ENDPOINT", "http://viewer:18890/")))
            .ShouldBe(new Uri("http://viewer:18890/v1/traces"));
        Tracing.TracesEndpoint(Configuration(
                ("OTEL_EXPORTER_OTLP_ENDPOINT", "http://other:1"),
                ("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", "http://viewer:2/v1/traces")))
            .ShouldBe(new Uri("http://viewer:2/v1/traces"));
    }

    [Test]
    public void A_setting_that_is_no_url_stops_the_start()
    {
        Should.Throw<InvalidOperationException>(() =>
                Tracing.TracesEndpoint(Configuration(("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", "not a url"))))
            .Message.ShouldContain("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT");
        Should.Throw<InvalidOperationException>(() =>
            Tracing.TracesEndpoint(Configuration(("OTEL_EXPORTER_OTLP_ENDPOINT", "ftp://host"))));
    }

    [TestCase(null, false)]
    [TestCase("http://127.0.0.1:1/v1/traces", true)]
    public async Task Tracing_is_registered_only_with_an_endpoint(string? endpoint, bool registered)
    {
        var builder = WebApplication.CreateBuilder();
        if (endpoint is not null)
        {
            builder.Configuration.AddInMemoryCollection(
                [new KeyValuePair<string, string?>("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", endpoint)]);
        }

        builder.AddElysionTracing();
        await using var app = builder.Build();

        (app.Services.GetService<TracerProvider>() is not null).ShouldBe(registered);
    }

    [Test]
    public void A_span_takes_the_request_id_of_its_parent_and_loses_the_url_and_the_headers()
    {
        using var source = new ActivitySource("Elysion.Tests.Tracing");
        using var listener = new ActivityListener
        {
            ShouldListenTo = candidate => candidate.Name == source.Name,
            Sample = (ref ActivityCreationOptions<ActivityContext> _) => ActivitySamplingResult.AllDataAndRecorded,
        };
        ActivitySource.AddActivityListener(listener);
        var processor = new ElysionSpanProcessor();

        using var request = source.StartActivity("GET /boards/{id}")!;
        request.SetTag(Tracing.RequestIdAttribute, "req-12345678");
        using var call = source.StartActivity("GET")!;
        processor.OnStart(call);
        call.SetTag("url.full", "http://realtime:3000/internal/boards/1?token=secret");
        call.SetTag("url.query", "token=secret");
        call.SetTag("user_agent.original", "agent");
        call.SetTag("http.request.header.authorization", "Bearer secret");
        call.SetTag("server.address", "realtime");
        call.SetTag("http.route", "/boards/{id}");
        processor.OnEnd(call);

        call.GetTagItem(Tracing.RequestIdAttribute).ShouldBe("req-12345678");
        call.TagObjects.Select(tag => tag.Key)
            .ShouldBe(["requestId", "server.address", "http.route"], ignoreOrder: true);
    }

    [Test]
    public async Task The_request_span_carries_the_request_id()
    {
        // The server span stops after the response has reached the client, so the test waits for it instead of
        // reading it right after the response.
        var requestId = new TaskCompletionSource<object?>(TaskCreationOptions.RunContinuationsAsynchronously);
        using var listener = new ActivityListener
        {
            ShouldListenTo = candidate => candidate.Name == "Microsoft.AspNetCore",
            Sample = (ref ActivityCreationOptions<ActivityContext> _) => ActivitySamplingResult.AllDataAndRecorded,
            ActivityStopped = activity =>
            {
                if (activity.GetTagItem(Tracing.RequestIdAttribute) is "req-trace-0001")
                {
                    requestId.TrySetResult(activity.GetTagItem(Tracing.RequestIdAttribute));
                }
            },
        };
        ActivitySource.AddActivityListener(listener);
        using var factory = new ApiFactory();
        using var client = factory.CreateClient();
        using var message = new HttpRequestMessage(HttpMethod.Get, "/health");
        message.Headers.Add(RequestIdMiddleware.HeaderName, "req-trace-0001");

        using var response = await client.SendAsync(message);

        (await requestId.Task.WaitAsync(TimeSpan.FromSeconds(10))).ShouldBe("req-trace-0001");
    }
}
