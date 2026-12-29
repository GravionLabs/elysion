using System.Net.Http.Headers;

using Elysion.BusinessBackend.Api.Files;

using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

using Shouldly;

namespace Elysion.BusinessBackend.Tests;

/// <summary>
/// The store of an <see cref="ApiFactory"/> with a hook in front of the file work that follows a commit (copying and
/// deleting a prefix). Unlike <see cref="InMemoryFileStore"/> it honours the token those two are given.
/// </summary>
public sealed class FileWorkStore(
    IFileStore inner,
    Func<IServiceProvider, Task> beforeFileWork,
    IServiceProvider services,
    Func<string, Task>? beforeDelete = null)
    : IFileStore
{
    /// <summary>
    /// Sends the request and aborts it when the file work starts; returns once the server is done with it, so that
    /// the caller sees what the request left in the store.
    /// </summary>
    public static async Task AbortWhenFileWorkStartsAsync(ApiFactory factory,
        AuthenticationHeaderValue authorization,
        HttpMethod method,
        string url)
    {
        using var client = new CancellationTokenSource();
        var served = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        await using var server = With(factory,
            async provider =>
            {
                var aborted = provider.GetRequiredService<IHttpContextAccessor>().HttpContext!.RequestAborted;
                await client.CancelAsync();
                // The server learns of it on its own time.
                var seen = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                await using var registration = aborted.Register(() => seen.TrySetResult());
                await seen.Task.WaitAsync(TimeSpan.FromSeconds(10));
            },
            served);
        using var http = server.CreateClient();
        using var request = new HttpRequestMessage(method, url);
        request.Headers.Authorization = authorization;

        await Should.ThrowAsync<OperationCanceledException>(() => http.SendAsync(request, client.Token));
        await served.Task.WaitAsync(TimeSpan.FromSeconds(10));
    }

    /// <summary>A server on the factory's data whose store fails when the file work starts.</summary>
    public static WebApplicationFactory<Program> Failing(ApiFactory factory) =>
        With(factory, _ => throw new HttpRequestException("The store is down."), served: null);

    /// <summary>A server on the factory's data that runs <paramref name="beforeDelete"/> before it deletes one object.</summary>
    public static WebApplicationFactory<Program> BeforeDelete(ApiFactory factory, Func<string, Task> beforeDelete) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IFileStore>();
            services.AddSingleton<IFileStore>(provider =>
                new FileWorkStore(factory.Files, _ => Task.CompletedTask, provider, beforeDelete));
        }));

    private static WebApplicationFactory<Program> With(ApiFactory factory,
        Func<IServiceProvider, Task> beforeFileWork,
        TaskCompletionSource? served) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IFileStore>();
            services.AddSingleton<IFileStore>(provider =>
                new FileWorkStore(factory.Files, beforeFileWork, provider));
            if (served is not null)
            {
                services.AddSingleton<IStartupFilter>(new ServedFilter(served));
            }
        }));

    public Task EnsureReadyAsync(CancellationToken cancellationToken) => inner.EnsureReadyAsync(cancellationToken);

    public Task CheckAsync(CancellationToken cancellationToken) => inner.CheckAsync(cancellationToken);

    public Task PutAsync(string key, Stream content, string contentType, CancellationToken cancellationToken) =>
        inner.PutAsync(key, content, contentType, cancellationToken);

    public Task<StoredFile?> GetAsync(string key, CancellationToken cancellationToken) =>
        inner.GetAsync(key, cancellationToken);

    public Task<bool> ExistsAsync(string key, CancellationToken cancellationToken) =>
        inner.ExistsAsync(key, cancellationToken);

    public Task<int> CountAsync(string prefix, CancellationToken cancellationToken) =>
        inner.CountAsync(prefix, cancellationToken);

    public Task<IReadOnlyList<string>> ListAsync(string prefix, CancellationToken cancellationToken) =>
        inner.ListAsync(prefix, cancellationToken);

    public Task<IReadOnlyList<StoredObject>> ListObjectsAsync(string prefix, CancellationToken cancellationToken) =>
        inner.ListObjectsAsync(prefix, cancellationToken);

    public async Task DeleteAsync(string key, CancellationToken cancellationToken)
    {
        if (beforeDelete is not null)
        {
            await beforeDelete(key);
        }

        cancellationToken.ThrowIfCancellationRequested();
        await inner.DeleteAsync(key, cancellationToken);
    }

    public async Task DeletePrefixAsync(string prefix, CancellationToken cancellationToken)
    {
        await beforeFileWork(services);
        cancellationToken.ThrowIfCancellationRequested();
        await inner.DeletePrefixAsync(prefix, cancellationToken);
    }

    public async Task CopyPrefixAsync(string sourcePrefix, string targetPrefix, CancellationToken cancellationToken)
    {
        await beforeFileWork(services);
        cancellationToken.ThrowIfCancellationRequested();
        await inner.CopyPrefixAsync(sourcePrefix, targetPrefix, cancellationToken);
    }

    /// <summary>Completes <paramref name="served"/> when the pipeline is done with a request.</summary>
    private sealed class ServedFilter(TaskCompletionSource served) : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use(async (_, following) =>
            {
                try
                {
                    await following();
                }
                finally
                {
                    served.TrySetResult();
                }
            });
            next(app);
        };
    }
}
