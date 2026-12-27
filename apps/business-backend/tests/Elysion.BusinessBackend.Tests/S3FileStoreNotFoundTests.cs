using System.Net;
using System.Net.Sockets;
using System.Text;

using Amazon.S3;

using Elysion.BusinessBackend.Api.Files;

using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>What a <c>404</c> of the store means, against a stub: a missing object is null, a missing bucket an error.</summary>
public class S3FileStoreNotFoundTests
{
    [TestCase("NoSuchKey", true)]
    [TestCase("NoSuchBucket", false)]
    public async Task Get_is_null_only_for_a_missing_object(string code, bool isNull)
    {
        var port = FreePort();
        using var server = new HttpListener();
        server.Prefixes.Add($"http://127.0.0.1:{port}/");
        server.Start();
        var serving = AnswerNotFoundAsync(server, code);
        using var store = new S3FileStore(
            Options.Create(new Api.Files.FileOptions
            {
                Endpoint = $"http://127.0.0.1:{port}",
                Bucket = "elysion-files-test",
                AccessKey = "elysion",
                SecretKey = "elysion123",
            }),
            NullLogger<S3FileStore>.Instance);

        if (isNull)
        {
            (await store.GetAsync("a", CancellationToken.None)).ShouldBeNull();
        }
        else
        {
            await Should.ThrowAsync<AmazonS3Exception>(() => store.GetAsync("a", CancellationToken.None));
        }

        server.Stop();
        await serving;
    }

    private static int FreePort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    private static async Task AnswerNotFoundAsync(HttpListener server, string code)
    {
        var body = Encoding.UTF8.GetBytes($"<Error><Code>{code}</Code><Message>stub</Message></Error>");
        while (server.IsListening)
        {
            try
            {
                var context = await server.GetContextAsync();
                context.Response.StatusCode = (int)HttpStatusCode.NotFound;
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
