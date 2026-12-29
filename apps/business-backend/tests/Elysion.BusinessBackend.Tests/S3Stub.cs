using System.Net;
using System.Net.Sockets;
using System.Text;

using Elysion.BusinessBackend.Api.Files;

using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Elysion.BusinessBackend.Tests;

/// <summary>An S3 API that gives every request the same XML answer, and an <see cref="S3FileStore"/> that asks it.</summary>
public sealed class S3Stub : IAsyncDisposable
{
    private readonly HttpListener _server = new();
    private readonly Task _serving;

    public S3Stub(HttpStatusCode status, string body)
    {
        var port = FreePort();
        _server.Prefixes.Add($"http://127.0.0.1:{port}/");
        _server.Start();
        _serving = AnswerAsync(status, Encoding.UTF8.GetBytes(body));
        Store = new S3FileStore(
            Options.Create(new Api.Files.FileOptions
            {
                Endpoint = $"http://127.0.0.1:{port}",
                Bucket = "elysion-files-test",
                AccessKey = "elysion",
                SecretKey = "elysion123",
            }),
            NullLogger<S3FileStore>.Instance);
    }

    public S3FileStore Store { get; }

    public async ValueTask DisposeAsync()
    {
        Store.Dispose();
        _server.Stop();
        await _serving;
        _server.Close();
    }

    private static int FreePort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    private async Task AnswerAsync(HttpStatusCode status, byte[] body)
    {
        while (_server.IsListening)
        {
            try
            {
                var context = await _server.GetContextAsync();
                context.Response.StatusCode = (int)status;
                context.Response.ContentType = "application/xml";
                await context.Response.OutputStream.WriteAsync(body);
                context.Response.Close();
            }
            catch (Exception e) when (e is HttpListenerException or ObjectDisposedException)
            {
                return;
            }
        }
    }
}
