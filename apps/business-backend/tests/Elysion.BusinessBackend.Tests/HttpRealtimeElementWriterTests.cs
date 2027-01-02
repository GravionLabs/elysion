using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Text;
using System.Text.Json;

using Elysion.BusinessBackend.Api.Elements;
using Elysion.BusinessBackend.Api.Identity;
using Elysion.BusinessBackend.Api.Voting;

using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>The call from a write of elements (#961) to the realtime service's internal route.</summary>
public class HttpRealtimeElementWriterTests
{
    private sealed class Handler(Func<HttpRequestMessage, Task<HttpResponseMessage>> respond) : HttpMessageHandler
    {
        public List<(HttpRequestMessage Request, string Body)> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            Requests.Add((request,
                request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken)));
            return await respond(request);
        }
    }

    private static readonly Guid Board = Guid.NewGuid();
    private static readonly JsonElement Elements = JsonDocument.Parse("""[{"id":"a","type":"text"}]""").RootElement;

    private static HttpRealtimeElementWriter Writer(Handler handler, string url = "http://realtime.test:3000/") =>
        new(new HttpClient(handler),
            Options.Create(new RealtimeOptions { Url = url }),
            Options.Create(new InternalApiOptions { Secret = ApiFactory.InternalSecret }),
            TimeProvider.System,
            NullLogger<HttpRealtimeElementWriter>.Instance);

    private static Task<RealtimeElementWriteResult> Write(HttpRealtimeElementWriter writer, JsonElement? agenda = null) =>
        writer.WriteAsync(Board, ElementWriteMode.Merge, Elements, agenda, CancellationToken.None);

    private static Handler Answering(HttpStatusCode status, string json) =>
        new(_ => Task.FromResult(new HttpResponseMessage(status)
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json"),
        }));

    [Test]
    public async Task Posts_the_mode_and_the_elements_with_its_media_type_and_a_signed_service_token()
    {
        var handler = Answering(HttpStatusCode.OK, """{"changed":2,"deleted":1}""");

        (await Write(Writer(handler))).ShouldBe(
            new RealtimeElementWriteResult(RealtimeElementWriteStatus.Written, 2, 1));

        var (request, body) = handler.Requests.ShouldHaveSingleItem();
        request.Method.ShouldBe(HttpMethod.Post);
        request.RequestUri!.ToString().ShouldBe($"http://realtime.test:3000/internal/boards/{Board}/elements");
        request.Content!.Headers.ContentType!.MediaType.ShouldBe(HttpRealtimeElementWriter.MediaType);
        var json = JsonDocument.Parse(body).RootElement;
        json.GetProperty("mode").GetString().ShouldBe("merge");
        json.GetProperty("elements")[0].GetProperty("type").GetString().ShouldBe("text");
        new JwtSecurityTokenHandler().ValidateToken(request.Headers.Authorization!.Parameter!,
                new TokenValidationParameters
                {
                    ValidIssuer = "elysion-business-backend",
                    ValidAudience = "elysion-realtime",
                    IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(ApiFactory.InternalSecret)),
                    ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
                },
                out _)
            .ShouldNotBeNull();
    }

    [Test]
    public async Task Sends_an_agenda_only_when_there_is_one_and_says_when_the_board_is_not_stored()
    {
        var handler = Answering(HttpStatusCode.OK, """{"changed":2,"deleted":0,"stored":false}""");

        await Write(Writer(handler));
        var result = await Write(Writer(handler), JsonDocument.Parse("""[{"id":"i"}]""").RootElement);

        result.Stored.ShouldBeFalse();
        // `null` would be refused: the service takes a list or nothing.
        JsonDocument.Parse(handler.Requests[0].Body).RootElement.TryGetProperty("agenda", out _).ShouldBeFalse();
        JsonDocument.Parse(handler.Requests[1].Body)
            .RootElement.GetProperty("agenda")[0]
            .GetProperty("id")
            .GetString()
            .ShouldBe("i");
    }

    [Test]
    public async Task A_400_is_invalid_and_a_422_or_413_over_a_limit_with_the_message_of_the_service()
    {
        var invalid = await Write(Writer(Answering(HttpStatusCode.BadRequest,
            """{"statusCode":400,"message":"elements[0].x must be a number.","error":"Bad Request"}""")));
        var over = await Write(Writer(Answering(HttpStatusCode.UnprocessableEntity,
            """{"statusCode":422,"message":"A board holds at most 20000 elements."}""")));
        var large = await Write(Writer(Answering(HttpStatusCode.RequestEntityTooLarge, "not json")));

        invalid.ShouldBe(new RealtimeElementWriteResult(RealtimeElementWriteStatus.Invalid,
            Detail: "elements[0].x must be a number."));
        over.ShouldBe(new RealtimeElementWriteResult(RealtimeElementWriteStatus.OverLimit,
            Detail: "A board holds at most 20000 elements."));
        large.ShouldBe(new RealtimeElementWriteResult(RealtimeElementWriteStatus.OverLimit));
    }

    [Test]
    public async Task Other_failures_and_no_realtime_url_are_unavailable()
    {
        var refused = new Handler(_ => Task.FromResult(new HttpResponseMessage(HttpStatusCode.Unauthorized)));
        var down = new Handler(_ => throw new HttpRequestException("connection refused"));
        var slow = new Handler(_ => throw new TaskCanceledException("timed out"));
        var unused = new Handler(_ => throw new InvalidOperationException("must not be called"));

        (await Write(Writer(refused))).Status.ShouldBe(RealtimeElementWriteStatus.Unavailable);
        (await Write(Writer(down))).Status.ShouldBe(RealtimeElementWriteStatus.Unavailable);
        (await Write(Writer(slow))).Status.ShouldBe(RealtimeElementWriteStatus.Unavailable);
        (await Write(Writer(unused, ""))).Status.ShouldBe(RealtimeElementWriteStatus.Unavailable);
        unused.Requests.ShouldBeEmpty();
    }
}
