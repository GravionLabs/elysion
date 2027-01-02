using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;

using Elysion.BusinessBackend.Api.Identity;
using Elysion.BusinessBackend.Api.Voting;

using Microsoft.Extensions.Options;

namespace Elysion.BusinessBackend.Api.Elements;

/// <summary>How the realtime service answered a write of elements.</summary>
public enum RealtimeElementWriteStatus
{
    Written,

    /// <summary>An element is malformed (400): <see cref="RealtimeElementWriteResult.Detail"/> says which and why.</summary>
    Invalid,

    /// <summary>The write takes the board over a limit of a client (422, ADR 0026): elements, size of the change or of the board.</summary>
    OverLimit,

    /// <summary>The service is not configured, did not answer or failed: nothing was written.</summary>
    Unavailable,
}

/// <param name="Stored">
/// For a write: whether the board is stored. False when the change is live and its save is still tried again. True from an older
/// realtime service, which does not say.
/// </param>
public sealed record RealtimeElementWriteResult(
    RealtimeElementWriteStatus Status,
    int Changed = 0,
    int Deleted = 0,
    string? Detail = null,
    bool Stored = true);

/// <summary>The two writes of the public API (#961).</summary>
public static class ElementWriteMode
{
    /// <summary><c>PUT</c>: the board gets exactly the elements of the body.</summary>
    public const string Replace = "replace";

    /// <summary><c>PATCH</c>: the elements of the body are added or changed, field by field.</summary>
    public const string Merge = "merge";
}

/// <summary>
/// Has the realtime service merge elements into the live document of a board (#961), by the path of a restore (ADR 0032): the
/// service holds the document, so a write never goes around the clients that have it open.
/// </summary>
public interface IRealtimeElementWriter
{
    /// <param name="mode"><see cref="ElementWriteMode.Replace"/> or <see cref="ElementWriteMode.Merge"/>.</param>
    /// <param name="elements">The JSON list of the elements, as the caller sent it.</param>
    /// <param name="agenda">
    /// The agenda of a template (#1386), a JSON list, written in the same update; null leaves the one of the board. An older
    /// realtime service ignores it.
    /// </param>
    Task<RealtimeElementWriteResult> WriteAsync(
        Guid boardId,
        string mode,
        JsonElement elements,
        JsonElement? agenda,
        CancellationToken cancellationToken);
}

/// <summary>
/// Posts to <c>{REALTIME_URL}/internal/boards/{boardId}/elements</c> with the service token of <see cref="HttpVotingNotifier"/>.
/// Its media type is the service's own, so the service reads the body after it checked the token, with its own limit.
/// </summary>
public sealed partial class HttpRealtimeElementWriter(
    HttpClient http,
    IOptions<RealtimeOptions> realtime,
    IOptions<InternalApiOptions> internalApi,
    TimeProvider time,
    ILogger<HttpRealtimeElementWriter> logger) : IRealtimeElementWriter
{
    public const string MediaType = "application/vnd.elysion.elements+json";

    /// <summary>The service loads the board when nobody has it open, merges and stores it before it answers.</summary>
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(30);

    /// <summary>The largest body the service reads (<c>MAX_BODY_BYTES</c> of its <c>internal-elements.controller.ts</c>).</summary>
    public const int MaxBodyBytes = 2 * 1024 * 1024;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    /// <summary>The body of the call, for a caller who has to know its size before (<see cref="MaxBodyBytes"/>).</summary>
    public static byte[] Body(string mode, JsonElement elements, JsonElement? agenda) =>
        JsonSerializer.SerializeToUtf8Bytes(new { mode, elements, agenda }, Json);

    public async Task<RealtimeElementWriteResult> WriteAsync(
        Guid boardId,
        string mode,
        JsonElement elements,
        JsonElement? agenda,
        CancellationToken cancellationToken)
    {
        var url = realtime.Value.Url.Trim();
        if (url.Length == 0)
        {
            NotConfigured(logger, RealtimeOptions.UrlSetting);
            return new(RealtimeElementWriteStatus.Unavailable);
        }

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post,
                new Uri(new Uri(url), $"/internal/boards/{boardId}/elements"))
            {
                Content = new ByteArrayContent(Body(mode, elements, agenda))
                {
                    Headers = { ContentType = new MediaTypeHeaderValue(MediaType) },
                },
            };
            request.Headers.Authorization = new("Bearer",
                RealtimeServiceToken.Sign(internalApi.Value.Secret, time.GetUtcNow(), HttpVotingNotifier.Lifetime));
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(Timeout);
            using var response = await http.SendAsync(request, timeout.Token);
            switch (response.StatusCode)
            {
                case HttpStatusCode.OK:
                    var written = await response.Content.ReadFromJsonAsync<WrittenBody>(Json, timeout.Token);
                    return new(RealtimeElementWriteStatus.Written,
                        written?.Changed ?? 0,
                        written?.Deleted ?? 0,
                        Stored: written?.Stored ?? true);
                case HttpStatusCode.BadRequest:
                    return new(RealtimeElementWriteStatus.Invalid,
                        Detail: await MessageAsync(response, timeout.Token));
                case HttpStatusCode.UnprocessableEntity or HttpStatusCode.RequestEntityTooLarge:
                    return new(RealtimeElementWriteStatus.OverLimit,
                        Detail: await MessageAsync(response, timeout.Token));
                default:
                    Refused(logger, boardId, (int)response.StatusCode);
                    return new(RealtimeElementWriteStatus.Unavailable);
            }
        }
        catch (Exception e) when (e is HttpRequestException or UriFormatException or JsonException
                                  || (e is OperationCanceledException && !cancellationToken.IsCancellationRequested))
        {
            Failed(logger, boardId, e.GetType().Name);
            return new(RealtimeElementWriteStatus.Unavailable);
        }
    }

    /// <summary>The <c>message</c> of the service's error (NestJS: text, or a list of texts); null when it has none.</summary>
    private static async Task<string?> MessageAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            using var body = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken),
                cancellationToken: cancellationToken);
            if (body.RootElement.ValueKind != JsonValueKind.Object
                || !body.RootElement.TryGetProperty("message", out var message))
            {
                return null;
            }

            return message.ValueKind switch
            {
                JsonValueKind.String => message.GetString(),
                JsonValueKind.Array => string.Join(' ',
                    message.EnumerateArray()
                        .Where(m => m.ValueKind == JsonValueKind.String)
                        .Select(m => m.GetString())),
                _ => null,
            };
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private sealed record WrittenBody(int Changed, int Deleted, bool? Stored);

    [LoggerMessage(Level = LogLevel.Warning, Message = "{Setting} is not set, so no elements can be written.")]
    private static partial void NotConfigured(ILogger logger, string setting);

    [LoggerMessage(Level = LogLevel.Warning,
        Message = "The realtime service refused to write the elements of board {BoardId} with {Status}.")]
    private static partial void Refused(ILogger logger, Guid boardId, int status);

    [LoggerMessage(Level = LogLevel.Warning,
        Message = "The realtime service could not be asked to write the elements of board {BoardId}: {Error}.")]
    private static partial void Failed(ILogger logger, Guid boardId, string error);
}
